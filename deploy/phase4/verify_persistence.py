#!/usr/bin/env python3
"""Compare synthetic WADO-RS objects before/after a Phase 4 restart."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import urllib.error
import urllib.request


def fetch(url, accept=None):
    headers = {"Accept": accept} if accept else {}
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status, dict(response.headers), response.read()
    except urllib.error.HTTPError as error:
        return error.code, dict(error.headers), error.read()


def extract_dicom(content_type, body):
    if "multipart/related" in content_type.lower():
        marker = body.find(b"\r\n\r\n")
        if marker >= 0:
            part_headers = body[:marker]
            payload = body[marker + 4:]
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
    raise RuntimeError("WADO-RS response did not contain a Part 10 DICOM")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--manifest", required=True, type=Path)
    args = parser.parse_args()
    data = json.loads(args.manifest.read_text(encoding="utf-8"))
    if data.get("status") != "PASS" or not data.get("objects"):
        raise SystemExit("Manifest must be a passing Phase 3/4 workflow report with object hashes")
    base = args.base_url.rstrip("/")
    for obj in data["objects"]:
        url = (f"{base}/dicom-web/studies/{obj['studyUID']}/series/"
               f"{obj['seriesUID']}/instances/{obj['sopUID']}")
        status, headers, body = fetch(url, 'multipart/related; type="application/dicom"')
        content_type = next((v for k, v in headers.items() if k.lower() == "content-type"), "")
        dicom = extract_dicom(content_type, body)
        digest = hashlib.sha256(dicom).hexdigest()
        if status != 200 or digest != obj["sha256"]:
            raise RuntimeError(f"Persistence mismatch for synthetic SOP {obj['sopUID']}")
    print(json.dumps({"status": "PASS", "retrievedObjects": len(data["objects"]),
                      "allSha256Matched": True}, indent=2))


if __name__ == "__main__":
    main()
