"""Verify an ARM64 local image without starting PACS or mounting host data."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import subprocess
import tarfile
import tempfile

from prepare_context import CREDENTIAL, known_secrets
from verify import render_config


def docker(*args, data=None):
    return subprocess.check_output(["docker", *args], input=data)


def scan_layers(image, expected_layers):
    forbidden = known_secrets()
    with tempfile.TemporaryDirectory(prefix="raccoon-layers-") as tmp:
        archive = Path(tmp) / "image.tar"
        docker("image", "save", "-o", str(archive), image)
        with tarfile.open(archive) as outer:
            manifest, = json.load(outer.extractfile("manifest.json"))
            config_bytes = outer.extractfile(manifest["Config"]).read()
            if any(key in config_bytes for key in forbidden) or CREDENTIAL.search(config_bytes):
                raise ValueError("Credential in image config or build history")
            layers = manifest["Layers"]
            if json.loads(config_bytes)["rootfs"]["diff_ids"] != expected_layers:
                raise ValueError("Exported layer list differs from the inspected image")
            for n, layer in enumerate(layers, 1):
                count = 0
                with tarfile.open(fileobj=outer.extractfile(layer), mode="r|*") as contents:
                    for member in contents:
                        path = PurePosixPath(member.name)
                        if (".git" in path.parts or "raccoon-storage" in path.parts
                                or path.name == ".env" or path.name.startswith(".env.")
                                or path.suffix.lower() in (".dcm", ".dicom", ".wt", ".jpg", ".jpeg",
                                                           ".multipart", ".bak", ".log")
                                or str(path).startswith(("data/db/", "dicomFiles/"))):
                            raise ValueError(f"Excluded path in layer {n}: {path}")
                        if not member.isfile():
                            continue
                        count += 1
                        stream = contents.extractfile(member)
                        tail = b""
                        first = True
                        while chunk := stream.read(1024 * 1024):
                            if first and (chunk.startswith(b"\xff\xd8\xff") or chunk[128:132] == b"DICM"):
                                raise ValueError(f"Image data in layer {n}: {path}")
                            first = False
                            block = tail + chunk
                            if any(key in block for key in forbidden) or CREDENTIAL.search(block):
                                raise ValueError(f"Credential content in layer {n}: {path}")
                            tail = block[-1024:]
                print(f"Layer {n}/{len(layers)}: {count} regular files checked", flush=True)


def inspect(image, context):
    info, = json.loads(docker("image", "inspect", image))
    if info["Os"] != "linux" or info["Architecture"] != "arm64" or info["Config"].get("Volumes"):
        raise ValueError("Expected an ARM64 Linux image without implicit volume mounts")
    env_names = {item.split("=", 1)[0] for item in info["Config"].get("Env", [])}
    if any(any(word in key for word in ("SECRET", "PASSWORD", "TOKEN", "PRIVATE_KEY")) for key in env_names):
        raise ValueError("Authentication setting baked into the runtime environment")
    image = info["Id"]
    args = ["run", "--rm", "--pull=never", "--network=none", "--cap-drop=ALL",
            "--security-opt=no-new-privileges", "-i"]
    # Compare the actual baked-in bytes to the audited context.
    checks = []
    for source in sorted(context.rglob("*")):
        if not source.is_file():
            continue
        dest = source.relative_to(context)
        if dest.parts[0] in {"Dockerfile", "runtime_root.py", "python-constraints.txt"}:
            continue
        if dest.parts[0] == "pm2":
            dest = Path("/opt") / dest
        elif dest.parts[0] == "app":
            dest = dest.relative_to("app")
        checks.append(hashlib.sha256(source.read_bytes()).hexdigest() + "  " + str(dest))
    docker(*args, "--entrypoint=sha256sum", image, "--check", "--status",
           data=("\n".join(checks) + "\n").encode())
    print(f"Image matches {len(checks)} context artifacts", flush=True)
    installed = docker(*args, "--entrypoint=python3", image, "-c",
                       'import importlib.metadata as m; print(chr(10).join('
                       'd.metadata["Name"]+"=="+d.version for d in m.distributions(path=["/opt/python"])))')
    if sorted(installed.decode().splitlines()) != sorted((context / "python-constraints.txt").read_text().splitlines()):
        raise ValueError("Python distributions differ from the pinned constraints")
    origin = "https://viewer.example.invalid:9443"
    result = docker(*args, "-e", "VIEWER_ORIGIN=" + origin, image, "cat",
                    "public/html/BL/bluelight/data/config.json")
    if result != render_config((context / "app/viewer-config.json.in").read_bytes(), origin):
        raise ValueError("Viewer configuration does not match the Phase 1 renderer")
    docker(*args, "--entrypoint=sh", image, "-ec", """
        for f in server.js routes.js utils/jwt-secrets.js render-viewer.cjs \
            public/html/BL/bluelight/scripts/readsome.js public/html/BL/bluelight/scripts/series-pager.js
        do node --check "$f"; done
        node -e 'for (const m of ["express","jsonwebtoken","bluebird","bcrypt","sharp","dicom-to-json"]) require(m)'
        node -e 'require("/opt/pm2/node_modules/pm2")'
        test "$(id -un)" = node
        python3 -c 'import cv2, flask, pydicom, highdicom'
        convert -version >/dev/null
        dcm2json --version >/dev/null
        test -x /opt/pm2/node_modules/.bin/pm2-runtime
        test -w /dicomFiles
        test "$(node -v)" = v14.21.3
        test "$(npm -v)" = 8.19.4
        test "$(node -p 'require("/opt/pm2/node_modules/pm2/package.json").version')" = 5.4.3
    """)
    # The course test harness needs a writable replay root for its throwaway key.
    # Only the harness comes from the host; code and dependencies come from the image.
    jwt_test = Path(__file__).with_name("test-jwt.cjs").read_bytes()
    print(docker(*args, "--entrypoint=sh", image, "-ec", """
        test_root=$(mktemp -d)
        cp --parents routes.js utils/jwt-secrets.js plugins/login/route/index.js \
            plugins/login/middleware/index.js models/user/passport.js "$test_root"
        cp plugins/config.js "$test_root/plugins/config.template.js"
        NODE_PATH="$PWD/node_modules" node - "$test_root"
    """, data=jwt_test).decode().strip())
    scan_layers(image, info["RootFS"]["Layers"])
    print(f"PASS {image} {info['Os']}/{info['Architecture']} {info['Size']} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("context", type=Path)
    parser.add_argument("--image", default="jpeg-to-pacs-raccoon:local")
    args = parser.parse_args()
    inspect(args.image, args.context)
