#!/usr/bin/env python3
"""Exercise the integrated frontend/API/Raccoon path with synthetic images."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid

from PIL import Image, ImageDraw


def request(url, method="GET", headers=None, body=None):
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()


def field(tag, value):
    return {"Value": [value]}


def values(dataset, tag):
    return dataset.get(tag, {}).get("Value", [])


def multipart_form(fields, images):
    boundary = "phase3-" + uuid.uuid4().hex
    chunks = []
    for name, value in fields.items():
        chunks.extend([
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n".encode(),
            str(value).encode(), b"\r\n",
        ])
    for path in images:
        chunks.extend([
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{path.name}\"\r\nContent-Type: image/jpeg\r\n\r\n".encode(),
            path.read_bytes(), b"\r\n",
        ])
    chunks.append(f"--{boundary}--\r\n".encode())
    return boundary, b"".join(chunks)


def upload(base, fields, images):
    boundary, body = multipart_form(fields, images)
    status, _, raw = request(base + "/convert", "POST", {
        "Content-Type": f"multipart/form-data; boundary={boundary}",
    }, body)
    try:
        result = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"upload returned HTTP {status} with invalid JSON") from exc
    if status != 201 or result.get("status") != "stored":
        raise RuntimeError(f"upload failed (HTTP {status}, code={result.get('code', 'unknown')})")
    return status, result


def dicom_from_response(content_type, body):
    if "multipart/related" in content_type.lower():
        header_end = body.find(b"\r\n\r\n")
        if header_end >= 0:
            part_headers = body[:header_end]
            payload = body[header_end + 4:]
            match = re.search(rb"(?im)^content-length:\s*(\d+)\s*$", part_headers)
            if match:
                payload = payload[:int(match.group(1))]
            else:
                boundary_end = payload.rfind(b"\r\n--")
                if boundary_end >= 0:
                    payload = payload[:boundary_end]
            if len(payload) > 132 and payload[128:132] == b"DICM":
                return payload
    if len(body) > 132 and body[128:132] == b"DICM":
        return body
    raise RuntimeError("WADO-RS response did not contain a DICOM object")


def check(name, status, expected, actual):
    return {"name": name, "httpStatus": status, "expected": expected, "actual": actual, "result": "PASS"}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--viewer-origin", default="http://127.0.0.1:18083")
    parser.add_argument("--workdir", required=True, type=Path)
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    work = args.workdir.resolve()
    image_dir = work / "synthetic-jpegs"
    image_dir.mkdir(parents=True, exist_ok=True)
    results = {"status": "FAIL", "baseUrl": base, "checks": [], "objects": []}

    try:
        status, headers, html = request(base + "/")
        if status != 200 or b"<!doctype html" not in html.lower():
            raise RuntimeError("frontend root did not return the built application")
        results["checks"].append(check("Frontend HTML via Nginx", status, "HTTP 200 HTML", "HTTP 200 HTML"))

        status, _, health = request(base + "/health")
        if status != 200 or json.loads(health).get("status") != "ok":
            raise RuntimeError("Nginx-to-API health proxy failed")
        results["checks"].append(check("Nginx /health -> API", status, "HTTP 200 status=ok", "HTTP 200 status=ok"))

        for index, color in enumerate(((231, 91, 71), (67, 167, 216), (101, 185, 111)), start=1):
            target = image_dir / f"synthetic-{index}.jpg"
            image = Image.new("RGB", (256, 256), color)
            ImageDraw.Draw(image).rectangle((32, 32, 224, 224), outline="white", width=6)
            image.save(target, format="JPEG", quality=88)

        common = {
            "patientId": "SYNTHETIC-PHASE3",
            "patientName": "Synthetic^Phase3",
            "studyDate": "2026-11-28",
            "studyDescription": "Synthetic integration workflow",
        }
        status, first = upload(base, {**common, "uploadMode": "new", "seriesMode": "new"}, [image_dir / "synthetic-1.jpg", image_dir / "synthetic-2.jpg"])
        study_uid = first["studyInstanceUID"]
        first_series_uid = first["seriesInstanceUID"]
        results["checks"].append(check("Web API new Study + initial Series (2 images)", status, "HTTP 201, two stored SOPs", f"HTTP 201, {first['receivedFiles']} stored SOPs"))

        status, second = upload(base, {**common, "uploadMode": "existing", "seriesMode": "new", "studyInstanceUID": study_uid}, [image_dir / "synthetic-3.jpg"])
        second_series_uid = second["seriesInstanceUID"]
        results["checks"].append(check("Web API new Series in existing Study", status, "HTTP 201, same Study and new Series UID", f"HTTP 201, same Study={second['studyInstanceUID'] == study_uid}, new Series={second_series_uid != first_series_uid}"))

        status, third = upload(base, {**common, "uploadMode": "existing", "seriesMode": "existing", "studyInstanceUID": study_uid, "seriesInstanceUID": first_series_uid}, [image_dir / "synthetic-3.jpg"])
        results["checks"].append(check("Web API append to existing Series", status, "HTTP 201, same Study and Series UID", f"HTTP 201, same Study={third['studyInstanceUID'] == study_uid}, same Series={third['seriesInstanceUID'] == first_series_uid}"))

        query = urllib.parse.urlencode({"StudyInstanceUID": study_uid})
        status, _, raw = request(base + "/studies?" + query)
        query_result = json.loads(raw)
        if status != 200 or query_result.get("total") != 1 or len(query_result.get("studies", [])) != 1:
            raise RuntimeError("API Study search did not return exactly the uploaded Study")
        viewer_url = query_result["studies"][0]["viewerUrl"]
        parsed_viewer = urllib.parse.urlparse(viewer_url)
        expected_viewer = urllib.parse.urlparse(args.viewer_origin)
        if (parsed_viewer.scheme, parsed_viewer.netloc) != (expected_viewer.scheme, expected_viewer.netloc) or urllib.parse.parse_qs(parsed_viewer.query).get("StudyInstanceUID") != [study_uid]:
            raise RuntimeError("API viewerUrl does not match the configured browser PACS origin or Study UID")
        results["checks"].append(check("API Study search and Viewer URL", status, "one Study and browser-reachable Viewer URL", "one Study; Viewer URL uses configured loopback PACS port"))

        qido_url = f"{parsed_viewer.scheme}://{parsed_viewer.netloc}/dicom-web/studies/{study_uid}/series"
        status, _, raw = request(f"{parsed_viewer.scheme}://{parsed_viewer.netloc}/dicom-web/studies?{query}", headers={"Accept": "application/dicom+json"})
        qido_studies = json.loads(raw)
        if status != 200 or len(qido_studies) != 1 or values(qido_studies[0], "0020000D") != [study_uid]:
            raise RuntimeError("QIDO-RS Study query did not return the expected Study UID")
        results["checks"].append(check("QIDO-RS Study", status, "one Study with expected Study UID", f"{len(qido_studies)} Study"))

        status, _, raw = request(qido_url, headers={"Accept": "application/dicom+json"})
        series = json.loads(raw)
        series_by_uid = {values(item, "0020000E")[0]: item for item in series}
        if status != 200 or set(series_by_uid) != {first_series_uid, second_series_uid}:
            raise RuntimeError("QIDO-RS Series result did not match the two expected Series")
        series_numbers = {uid: int(values(item, "00200011")[0]) for uid, item in series_by_uid.items()}
        if sorted(series_numbers.values()) != [1, 2]:
            raise RuntimeError("QIDO-RS SeriesNumber did not reflect initial and subsequent Series grouping")
        results["checks"].append(check("QIDO-RS Series via browser-reachable PACS URL", status, "two expected Series UIDs", f"{len(series)} Series"))
        results["checks"].append(check("SeriesNumber assignment", status, "SeriesNumber 1 and 2", f"SeriesNumber values {sorted(series_numbers.values())}"))

        expected_counts = {first_series_uid: 3, second_series_uid: 1}
        for series_uid, expected_count in expected_counts.items():
            url = f"{qido_url}/{series_uid}/instances"
            status, _, raw = request(url, headers={"Accept": "application/dicom+json"})
            instances = json.loads(raw)
            numbers = sorted(int(values(item, "00200013")[0]) for item in instances)
            if status != 200 or len(instances) != expected_count or numbers != list(range(1, expected_count + 1)):
                raise RuntimeError(f"QIDO-RS instance count/order mismatch for Series {series_uid}")
            results["checks"].append(check(f"QIDO-RS {expected_count} instance(s) in Series", status, f"{expected_count} instances numbered 1..{expected_count}", f"{len(instances)} instances numbered {numbers}"))

            for instance in instances:
                sop_uid = values(instance, "00080018")[0]
                url = f"{qido_url}/{series_uid}/instances/{sop_uid}"
                status, resp_headers, received = request(url, headers={"Accept": "multipart/related; type=\"application/dicom\""})
                content_type = next((value for key, value in resp_headers.items() if key.lower() == "content-type"), "")
                dicom = dicom_from_response(content_type, received)
                if status != 200 or b"DICM" not in dicom[128:132]:
                    raise RuntimeError(f"WADO-RS retrieve failed for SOP Instance {sop_uid}")
                digest = hashlib.sha256(dicom).hexdigest()
                results["objects"].append({
                    "studyUID": study_uid,
                    "seriesUID": series_uid,
                    "sopUID": sop_uid,
                    "instanceNumber": int(values(instance, "00200013")[0]),
                    "sha256": digest,
                })
                results["checks"].append(check("WADO-RS synthetic SOP Instance", status, "HTTP 200 DICOM Part 10", f"HTTP 200, {len(dicom)} bytes, SHA-256 {digest[:12]}…"))

        results["syntheticStudyUID"] = study_uid
        results["seriesUIDs"] = [first_series_uid, second_series_uid]
        results["status"] = "PASS"
    except Exception as error:
        results["failure"] = f"{type(error).__name__}: {error}"
        raise
    finally:
        work.mkdir(parents=True, exist_ok=True)
        report_path = work / "phase3-results.json"
        report_path.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({"status": results["status"], "checks": len(results["checks"]), "report": str(report_path), "studyUID": results.get("syntheticStudyUID")}, indent=2))


if __name__ == "__main__":
    main()
