"""Create a build context from pinned public Git objects and reviewed overlays."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

from verify import BLUELIGHT, HERE, RACCOON, git, verify

ROOT = HERE.parents[1]
SOURCE = ROOT / "vendor/raccoon"
VIEWER = Path("public/html/BL")
MANIFEST = HERE / "build-manifest.json"
PUBLIC_PROJECT_URL = "https://github.com/Reina1826/medical-informatics-extension"
ROOT_FILES = {"LICENSE", "DICOM2JPEG.py", "DICOM2JPEGFrame.py", "DICOM2JPEGAPI.py",
              "package.json", "package-lock.json", "requirements.txt", "routes.js", "server.js"}
PUBLIC_EXT = {".js", ".css", ".html", ".json", ".png", ".gif", ".svg", ".ico",
              ".woff", ".woff2", ".ttf", ".eot", ".map"}
CREDENTIAL = re.compile(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{40,}|"
                        rb"gh[pousr]_[A-Za-z0-9]{35,}|github_pat_[A-Za-z0-9_]{60,}|"
                        rb"eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{16,}")
MANIFEST_INPUTS = {
    "baseline.json",
    "patches/bluelight.patch",
    "patches/raccoon.patch",
    "overlay/bluelight/css/series-pager.css",
    "overlay/bluelight/data/config.json.in",
    "overlay/bluelight/scripts/series-pager.js",
    "overlay/raccoon/routes.js",
    "overlay/raccoon/server.js",
    "overlay/raccoon/utils/jwt-secrets.js",
    "licenses/BlueLight.LICENSE",
    "licenses/Raccoon.LICENSE",
    "Dockerfile",
    "entrypoint.sh",
    "inspect_image.py",
    "prepare_context.py",
    "python-constraints.txt",
    "render-viewer.cjs",
    "runtime_root.py",
    "test-jwt.cjs",
    "verify.py",
    "pm2/package.json",
    "pm2/package-lock.json",
}


def validate_manifest():
    if not MANIFEST.is_file() or MANIFEST.is_symlink():
        raise ValueError("Required public build manifest is missing or unsafe")
    data = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if data.get("schemaVersion") != 1:
        raise ValueError("Unsupported build manifest schema")
    if data.get("upstream", {}).get("raccoon") != RACCOON:
        raise ValueError("Manifest Raccoon SHA differs from the required public pin")
    if data.get("upstream", {}).get("bluelight") != BLUELIGHT:
        raise ValueError("Manifest BlueLight SHA differs from the required public pin")
    expected = data.get("files")
    if not isinstance(expected, dict) or set(expected) != MANIFEST_INPUTS:
        raise ValueError("Build manifest entries differ from the fixed reviewed file set")
    for name in sorted(MANIFEST_INPUTS):
        path = HERE / name
        digest = expected[name]
        if not isinstance(digest, str) or not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"Invalid fixed SHA-256 entry: {name}")
        if not path.is_file() or path.is_symlink():
            raise ValueError(f"Required build input is missing or unsafe: {name}")
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        if actual != digest:
            raise ValueError(f"Public build manifest mismatch: {name}")


def known_secrets():
    patterns = {"routes.js": rb'jwt\.sign\(\{name:username\} , "([^"]+)"',
                "server.js": rb"secret: '([^']+)'",
                ".env.template": rb'MONGODB_PASSWORD="([^"]+)"'}
    return [re.search(pattern, git(SOURCE, "show", RACCOON + ":" + path))[1]
            for path, pattern in patterns.items()]


def runtime_path(path):
    if str(path) in ROOT_FILES or str(path) in {
            "models/dcmtk/dicom.dic", "models/formidable/LICENSE", "models/formidable/package.json",
            "config/log4js.default.json"}:
        return True
    if path.suffix == ".js" and path.parts[0] in {"api", "models", "web", "utils", "plugins"}:
        return True
    if path.parent == Path("models/DICOMWeb/iccprofiles") and path.suffix == ".icc":
        return True
    return (path.parts[0] == "public" and path.suffix in PUBLIC_EXT
            and path.name != "config.template.js")


def export(repo, commit, root, allowed):
    for record in git(repo, "ls-tree", "-rz", commit).split(b"\0"):
        if not record:
            continue
        meta, name = record.split(b"\t", 1)
        path = Path(name.decode())
        if not allowed(path):
            continue
        mode, kind, blob = meta.split()
        if mode not in (b"100644", b"100755") or kind != b"blob":
            raise ValueError(f"Unexpected Git entry: {path}")
        target = root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git(repo, "cat-file", "blob", blob.decode()))


def public_revision():
    result = subprocess.run(
        ["git", "-C", str(ROOT), "rev-parse", "--verify", "HEAD"],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False,
    )
    if result.returncode:
        return "uncommitted-public-candidate"
    revision = result.stdout.decode().strip()
    return revision if re.fullmatch(r"[0-9a-f]{40,64}", revision) else "uncommitted-public-candidate"


def assemble(ctx, replay):
    app = ctx / "app"
    # Skip originals replaced by reviewed overlays, including upstream fixed credentials.
    replacements = replay / "Raccoon"
    export(SOURCE, RACCOON, app, lambda p: runtime_path(p) and not (replacements / p).exists())
    export(SOURCE / VIEWER, BLUELIGHT, app / VIEWER,
           lambda p: str(p) == "LICENSE" or
           (p.parts[0] == "bluelight" and not (replay / "BlueLight" / p).exists()))
    for project, dest in (("Raccoon", app), ("BlueLight", app / VIEWER)):
        base = replay / project
        for src in base.rglob("*"):
            if src.is_file() and src.relative_to(base).as_posix() not in ("Dockerfile", "bluelight/data/config.json"):
                target = dest / src.relative_to(base)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, target)
    (app / "plugins/config.template.js").rename(app / "plugins/config.js")
    (app / "public/scripts/config.js").write_text(
        "const endpoint = api => ({hostName: location.hostname, port: location.port || "
        "(location.protocol === 'https:' ? '443' : '80'), http: location.protocol.slice(0,-1), api});\n"
        "var envConfig = {QIDO: endpoint('dicom-web'), WADO: endpoint('dicom-web'), "
        "FHIR: endpoint('api/fhir'), login: {enable:false,jwt:false}, backend: {baseUrl:location.origin}};\n")
    template = HERE / "overlay/bluelight/data/config.json.in"
    (app / "viewer-config.json.in").write_bytes(template.read_bytes())
    (app / "SOURCES.txt").write_text(
        f"Raccoon https://github.com/cylab-tw/raccoon {RACCOON}\n"
        f"BlueLight https://github.com/cylab-tw/bluelight {BLUELIGHT}\n"
        f"JPEG to PACS overlays {PUBLIC_PROJECT_URL} {public_revision()}\n")
    for name in ("Dockerfile", "render-viewer.cjs", "entrypoint.sh", "runtime_root.py",
                 "python-constraints.txt", "pm2/package.json", "pm2/package-lock.json"):
        (ctx / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(HERE / name, ctx / name)


def main(target):
    if target.exists():
        raise ValueError("Choose a new output directory; existing directories are never reused")
    validate_manifest()
    with tempfile.TemporaryDirectory(prefix="jpeg-to-pacs-replay-") as temp:
        ctx = Path(temp) / "context"
        ctx.mkdir()
        verify(SOURCE, "https://viewer.example.invalid", False,
               on_verified=lambda replay: assemble(ctx, replay))
        secrets = known_secrets()
        files = sorted(p for p in ctx.rglob("*") if p.is_file())
        for p in files:
            name = p.relative_to(ctx)
            data = p.read_bytes()
            if (p.is_symlink() or any(s.startswith(".") for s in name.parts)
                    or p.suffix.lower() in {".bak", ".dcm", ".dicom", ".jpg", ".jpeg", ".log", ".wt",
                                            ".multipart", ".pem", ".key"}
                    or data[128:132] == b"DICM" or data.startswith(b"\xff\xd8\xff")
                    or CREDENTIAL.search(data) or any(key in data for key in secrets)):
                raise ValueError(f"Blocked build input: {name}")
            print(hashlib.sha256(data).hexdigest(), name)
        ctx.rename(target)
        print(f"Approved {len(files)} files in {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    main(parser.parse_args().output.resolve())
