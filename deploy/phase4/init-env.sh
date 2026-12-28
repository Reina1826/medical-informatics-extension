#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 /absolute/path/to/runtime.env [--project-name NAME] [--image-tag SUFFIX] [--frontend-port PORT] [--raccoon-port PORT]" >&2
  exit 2
fi

output=$1
shift
case "$output" in
  /*) ;;
  *) echo "Output path must be absolute" >&2; exit 2 ;;
esac
if [ -e "$output" ]; then
  echo "Refusing to overwrite existing file: $output" >&2
  exit 1
fi

project_name=jpeg-to-pacs
image_tag=local
frontend_port=18282
raccoon_port=18283

while [ "$#" -gt 0 ]; do
  case "$1" in
    --project-name)
      [ "$#" -ge 2 ] || { echo "Missing value for --project-name" >&2; exit 2; }
      project_name=$2
      shift 2
      ;;
    --image-tag)
      [ "$#" -ge 2 ] || { echo "Missing value for --image-tag" >&2; exit 2; }
      image_tag=$2
      shift 2
      ;;
    --frontend-port)
      [ "$#" -ge 2 ] || { echo "Missing value for --frontend-port" >&2; exit 2; }
      frontend_port=$2
      shift 2
      ;;
    --raccoon-port)
      [ "$#" -ge 2 ] || { echo "Missing value for --raccoon-port" >&2; exit 2; }
      raccoon_port=$2
      shift 2
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

python3 - "$output" "$project_name" "$image_tag" "$frontend_port" "$raccoon_port" <<'PY'
import os
import secrets
import socket
import sys

path, project_name, image_tag, frontend_port, raccoon_port = sys.argv[1:]
parent = os.path.dirname(path)
if not os.path.isdir(parent):
    raise SystemExit("Output directory must already exist")
if not project_name or len(project_name) > 63 or not project_name[0].islower() and not project_name[0].isdigit():
    raise SystemExit("Project name must start with a lowercase letter or digit and be at most 63 characters")
if any(ch not in "abcdefghijklmnopqrstuvwxyz0123456789-_" for ch in project_name):
    raise SystemExit("Project name may contain only lowercase letters, digits, hyphen, and underscore")
ascii_alnum = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
if not image_tag or len(image_tag) > 128 or image_tag[0] not in ascii_alnum + "_":
    raise SystemExit("Image tag suffix must follow Docker tag syntax and be at most 128 characters")
if any(ch not in ascii_alnum + "_.-" for ch in image_tag):
    raise SystemExit("Image tag suffix may contain only letters, digits, underscore, dot, and hyphen")
try:
    ports = [int(frontend_port), int(raccoon_port)]
except ValueError:
    raise SystemExit("Frontend and Raccoon ports must be integers")
if any(port < 1024 or port > 65535 for port in ports):
    raise SystemExit("Frontend and Raccoon ports must be between 1024 and 65535")
if ports[0] == ports[1]:
    raise SystemExit("Frontend and Raccoon ports must be different")
for port in ports:
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        probe.bind(("127.0.0.1", port))
    except OSError as error:
        raise SystemExit(f"Port {port} is unavailable on 127.0.0.1: {error}")
    finally:
        probe.close()

def image_tags(suffix):
    return {
        "MONGODB_IMAGE": f"jpeg-to-pacs-mongodb:{suffix}",
        "RACCOON_IMAGE": f"jpeg-to-pacs-raccoon:{suffix}",
        "API_IMAGE": f"jpeg-to-pacs-api:{suffix}",
        "FRONTEND_IMAGE": f"jpeg-to-pacs-frontend:{suffix}",
    }

values = {
    "COMPOSE_PROJECT_NAME": project_name,
    "IMAGE_TAG_SUFFIX": image_tag,
    "MONGO_ROOT_USERNAME": "jtp_root_" + secrets.token_hex(8),
    "MONGO_ROOT_PASSWORD": secrets.token_hex(32),
    "MONGO_APP_USERNAME": "jtp_app_" + secrets.token_hex(8),
    "MONGO_APP_PASSWORD": secrets.token_hex(32),
    "SESSION_SECRET": secrets.token_hex(48),
    "JWT_SIGNING_SECRET": secrets.token_hex(48),
    "FRONTEND_PORT": str(ports[0]),
    "RACCOON_PORT": str(ports[1]),
    "MONGODB_NAME": "jpeg_to_pacs",
}
values.update(image_tags(image_tag))
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w", encoding="utf-8") as output:
    for name, value in values.items():
        output.write(f"{name}={value}\n")
os.chmod(path, 0o600)
print(f"Created private environment file (mode 0600): {path}")
print(f"Compose project: {project_name}; image suffix: {image_tag}; frontend port: {ports[0]}; Raccoon port: {ports[1]}")
PY
