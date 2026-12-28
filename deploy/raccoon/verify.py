"""Replay the course changes and verify authentication sources in isolation."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlsplit

HERE = Path(__file__).resolve().parent
RACCOON = "5bd8f08d42f56c33287ce9f4632548f36a03174b"
BLUELIGHT = "dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273"


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args])


def check_digest(data, expected, path):
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {path}")


def render_config(template, origin):
    url = urlsplit(origin)
    if (url.scheme not in ("http", "https") or not url.hostname
            or url.username is not None or url.password is not None
            or url.query or url.fragment or url.path not in ("", "/")):
        raise ValueError("viewer-origin must be an HTTP(S) origin without credentials or path")
    https = url.scheme == "https"
    config = json.loads(template)
    hostname = f"[{url.hostname}]" if ":" in url.hostname else url.hostname
    port = url.port if url.port is not None else (443 if https else 80)
    if port < 1:
        raise ValueError("viewer-origin requires a positive port")
    config["DICOMWebServersConfig"][0].update(enableHTTPS=https, hostname=hostname, PORT=port)
    return (json.dumps(config, indent=4, ensure_ascii=False) + "\n").encode()


def verify_auth_sources(source, work):
    # Derive the historical literals from the pinned public blobs without logging them.
    patterns = {
        "routes.js": rb'jwt\.sign\(\{name:username\} , "([^"]+)"',
        "server.js": rb"secret: '([^']+)'",
    }
    for path, pattern in patterns.items():
        match = re.search(pattern, git(source, "show", "HEAD:" + path))
        if not match:
            raise ValueError(f"Unexpected upstream auth source: {path}")
        literal = match[1]
        result = subprocess.run(
            ["git", "-C", str(source), "grep", "-l", "-F", "-f", "-", "HEAD", "--", "*.js"],
            input=literal + b"\n", stdout=subprocess.PIPE, check=True,
        )
        for hit in result.stdout.decode().splitlines():
            replaced = work / hit.removeprefix("HEAD:")
            if not replaced.is_file():
                raise ValueError(f"Historical credential in unmodified code: {hit}")
        for artifact in work.rglob("*"):
            if artifact.is_file() and literal in artifact.read_bytes():
                raise ValueError(f"Historical credential remains in {artifact.name}")


def verify(source, origin, expect_local_config, test_jwt=False, on_verified=None):
    rows = json.loads((HERE / "baseline.json").read_bytes())
    bl = source / "public/html/BL"
    repos = {"Raccoon": source, "BlueLight": bl}
    for repo, commit in [(source, RACCOON), (bl, BLUELIGHT)]:
        if git(repo, "rev-parse", "HEAD").decode().strip() != commit:
            raise ValueError(f"Unexpected upstream revision in {repo}")
    link = git(source, "ls-tree", "HEAD", "public/html/BL").decode()
    if link != f"160000 commit {BLUELIGHT}\tpublic/html/BL\n":
        raise ValueError("BlueLight gitlink differs from the pinned upstream commit")

    for project, repo in repos.items():
        license_file = HERE / "licenses" / f"{project}.LICENSE"
        if license_file.read_bytes() != git(repo, "show", "HEAD:LICENSE"):
            raise ValueError(f"License differs from upstream: {project}")

    with tempfile.TemporaryDirectory(prefix="course-replay-") as tmp:
        work = Path(tmp)
        for row in rows:
            repo = repos[row["project"]]
            path = row["path"]
            if row["upstream_sha256"] is None:
                if git(repo, "ls-tree", "HEAD", "--", path):
                    raise ValueError(f"Expected a new file: {path}")
                continue
            data = git(repo, "show", "HEAD:" + path)
            check_digest(data, row["upstream_sha256"], path)
            target = work / row["project"] / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

        for project in repos:
            patch = HERE / "patches" / (project.lower() + ".patch")
            git(work / project, "apply", "--no-index", "--check", str(patch))
            git(work / project, "apply", "--no-index", str(patch))
        for item in (HERE / "overlay").rglob("*"):
            if not item.is_file():
                continue
            scope, *parts = item.relative_to(HERE / "overlay").parts
            base = work / ("Raccoon" if scope == "raccoon" else "BlueLight/bluelight")
            target = base.joinpath(*parts)
            data = item.read_bytes()
            if target.name == "config.json.in":
                target = target.with_suffix("")
                row = next(r for r in rows if r["path"] == "bluelight/data/config.json")
                check_digest(data, row["template_sha256"], target)
                data = render_config(data, origin)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

        expected = {work / row["project"] / row["path"] for row in rows}
        expected.update(work / "Raccoon" / p for p in ("routes.js", "utils/jwt-secrets.js"))
        if {p for p in work.rglob("*") if p.is_file()} != expected:
            raise ValueError("Replayed file list differs from the manifest")
        for row in rows:
            path = row["path"]
            data = (work / row["project"] / path).read_bytes()
            if path == "bluelight/data/config.json" and not expect_local_config:
                print(f"OK  {path} (portable template verified, origin rendered)")
                continue
            check_digest(data, row.get("portable_sha256", row["local_sha256"]), path)
            print(f"OK  {row['project']}/{path}")


        root = work / "Raccoon"
        verify_auth_sources(source, root)
        print("OK  Replayed JWT overlays and checked historical signing/session keys")
        if on_verified is not None:
            on_verified(work)
        if test_jwt:
            for path in ("plugins/config.template.js", "plugins/login/route/index.js",
                         "plugins/login/middleware/index.js", "models/user/passport.js"):
                dest = root / path
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(git(source, "show", "HEAD:" + path))
            subprocess.run(["node", str(HERE / "test-jwt.cjs"), str(root)], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=HERE.parents[1] / "vendor/raccoon")
    parser.add_argument("--viewer-origin", default="https://viewer.example.invalid")
    parser.add_argument("--expect-local-config", action="store_true",
                        help="also match the originally recorded config.json bytes")
    parser.add_argument("--test-jwt", action="store_true", help="exercise JWT routes with isolated test dependencies")
    args = parser.parse_args()
    verify(args.source.resolve(), args.viewer_origin, args.expect_local_config, args.test_jwt)
