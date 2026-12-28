"""Collect the installed Debian runtime package closure in the builder."""
import os
from pathlib import Path
import subprocess

# The upstream server invokes DCMTK, ImageMagick and Python. OpenCV supplies its
# own FFmpeg libraries. The compiler, apt and the standalone ffmpeg CLI stay in the builder.
packages = subprocess.check_output([
    "apt-cache", "depends", "--recurse", "--installed", "--no-recommends", "--no-suggests",
    "--no-conflicts", "--no-breaks", "--no-replaces", "--no-enhances", "dcmtk",
    "imagemagick", "python3", "coreutils", "dash", "ca-certificates", "libc-bin",
    "libgl1", "libglib2.0-0", "libsm6", "libxext6", "libxrender1",
], text=True).splitlines()
packages = sorted({line for line in packages if line and line[0].isalnum()})
paths = subprocess.check_output(["dpkg-query", "-L", *packages], text=True).splitlines()
files = set()
for name in paths:
    path = Path(name)
    if not path.is_absolute() or (not path.is_symlink() and not path.is_file()):
        continue
    if path.parts[1] not in ("usr", "bin", "sbin", "lib", "etc"):
        continue
    if name.startswith("/usr/share/doc/") and path.name != "copyright" and not path.is_symlink():
        continue
    if any(part in {"examples", "tests", "test", "man"} for part in path.parts):
        continue
    files.add(name)

for link in Path("/etc/alternatives").iterdir():
    if link.is_symlink() and str(link.resolve()) in files:
        files.add(str(link))
        for directory in ("/usr/bin", "/bin"):
            alias = Path(directory) / link.name
            if alias.is_symlink() and alias.resolve() == link.resolve():
                files.add(str(alias))
files.update(["/usr/local/bin/node", "/usr/local/LICENSE", "/etc/ssl/certs/ca-certificates.crt",
              "/etc/nsswitch.conf", "/etc/passwd", "/etc/group", "/etc/ld.so.cache", "/bin/sh"])
root = Path("/runtime")
root.mkdir()
with subprocess.Popen(["tar", "cf", "-", "--no-recursion", "--null", "-T", "-"],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE) as pack:
    with subprocess.Popen(["tar", "xf", "-", "-C", str(root)], stdin=pack.stdout) as unpack:
        pack.stdout.close()
        pack.communicate(b"\0".join(os.fsencode(f.lstrip("/")) for f in sorted(files)) + b"\0")
        if unpack.wait() or pack.returncode:
            raise RuntimeError("Runtime package export failed")
(root / "usr/share/doc/raccoon-image").mkdir(parents=True)
(root / "usr/share/doc/raccoon-image/debian-packages.txt").write_bytes(subprocess.check_output(
    ["dpkg-query", "-W", "-f=${Package}=${Version}\\n", *packages]))
(root / "tmp").mkdir()
(root / "tmp").chmod(0o1777)
