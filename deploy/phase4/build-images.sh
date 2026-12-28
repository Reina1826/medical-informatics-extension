#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)
cd "$root"

tag_suffix=local
no_cache=0
context_dir=

usage() {
  cat >&2 <<'EOF'
Usage: build-images.sh [--tag-suffix SUFFIX] [--context-dir ABSOLUTE_PATH] [--no-cache]

Default tag suffix: local
Builds four linux/arm64 images and refuses to overwrite any target tag.
Docker build cache is enabled unless --no-cache is specified.
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --tag-suffix)
      [ "$#" -ge 2 ] || { echo "Missing value for --tag-suffix" >&2; usage; exit 2; }
      tag_suffix=$2
      shift 2
      ;;
    --context-dir)
      [ "$#" -ge 2 ] || { echo "Missing value for --context-dir" >&2; usage; exit 2; }
      context_dir=$2
      shift 2
      ;;
    --no-cache)
      no_cache=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

case "$tag_suffix" in
  ''|[!A-Za-z0-9_]*|*[!A-Za-z0-9_.-]*)
    echo "Image tag suffix must follow Docker tag syntax" >&2
    exit 2
    ;;
esac
if [ "$(printf '%s' "$tag_suffix" | wc -c | tr -d ' ')" -gt 128 ]; then
  echo "Image tag suffix must be at most 128 characters" >&2
  exit 2
fi

if [ -n "$context_dir" ]; then
  case "$context_dir" in
    /*) ;;
    *) echo "Context directory must be an absolute path" >&2; exit 2 ;;
  esac
  if [ ! -d "$context_dir" ]; then
    echo "Context directory does not exist: $context_dir" >&2
    exit 1
  fi
fi

raccoon_tag="jpeg-to-pacs-raccoon:$tag_suffix"
api_tag="jpeg-to-pacs-api:$tag_suffix"
frontend_tag="jpeg-to-pacs-frontend:$tag_suffix"
mongodb_tag="jpeg-to-pacs-mongodb:$tag_suffix"
tags="$raccoon_tag $api_tag $frontend_tag $mongodb_tag"
for tag in $tags; do
  if docker image inspect "$tag" >/dev/null 2>&1; then
    echo "Refusing to overwrite existing image tag: $tag" >&2
    echo "Choose a new suffix with --tag-suffix." >&2
    exit 1
  fi
done

if [ ! -e vendor/raccoon/.git ]; then
  git submodule update --init --recursive -- vendor/raccoon
elif [ ! -e vendor/raccoon/public/html/BL/.git ]; then
  git -C vendor/raccoon submodule update --init --recursive -- public/html/BL
fi
python3 -B deploy/raccoon/verify.py --source vendor/raccoon

work=$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-build.XXXXXX")
trap 'rm -rf "$work"' EXIT HUP INT TERM
expected_context="$work/raccoon-context"
python3 -B deploy/raccoon/prepare_context.py "$expected_context" > "$work/raccoon-inventory.txt"
if [ -n "$context_dir" ]; then
  python3 - "$expected_context" "$context_dir" <<'PY'
import hashlib
import stat
import sys
from pathlib import Path

def manifest(root):
    root = Path(root)
    result = {}
    for path in root.rglob("*"):
        relative = path.relative_to(root).as_posix()
        info = path.lstat()
        mode = stat.S_IMODE(info.st_mode)
        if stat.S_ISDIR(info.st_mode):
            result[relative] = ("dir", mode)
        elif stat.S_ISREG(info.st_mode):
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            result[relative] = ("file", mode, digest)
        else:
            raise SystemExit(f"Unsupported Build Context entry: {relative}")
    return result

expected, provided = manifest(sys.argv[1]), manifest(sys.argv[2])
if expected != provided:
    raise SystemExit("Provided Build Context differs from the verified public-source context")
PY
  echo "PASS: provided Build Context matches the verified context inventory"
else
  context_dir=$expected_context
fi

if [ "$no_cache" -eq 1 ]; then
  docker buildx build --pull --no-cache --platform linux/arm64 --load \
    --tag "$raccoon_tag" "$context_dir"
else
  docker buildx build --pull --platform linux/arm64 --load \
    --tag "$raccoon_tag" "$context_dir"
fi
python3 -B deploy/raccoon/inspect_image.py "$context_dir" --image "$raccoon_tag"

if [ "$no_cache" -eq 1 ]; then
  docker buildx build --pull --no-cache --platform linux/arm64 --load \
    --file api/Dockerfile --tag "$api_tag" api
  docker buildx build --pull --no-cache --platform linux/arm64 --load \
    --file frontend/Dockerfile --tag "$frontend_tag" frontend
  docker buildx build --pull --no-cache --platform linux/arm64 --load \
    --file deploy/phase4/mongodb/Dockerfile --tag "$mongodb_tag" deploy/phase4/mongodb
else
  docker buildx build --pull --platform linux/arm64 --load \
    --file api/Dockerfile --tag "$api_tag" api
  docker buildx build --pull --platform linux/arm64 --load \
    --file frontend/Dockerfile --tag "$frontend_tag" frontend
  docker buildx build --pull --platform linux/arm64 --load \
    --file deploy/phase4/mongodb/Dockerfile --tag "$mongodb_tag" deploy/phase4/mongodb
fi

for tag in $tags; do
  docker image inspect "$tag" --format '{{.RepoTags}} {{.Id}} {{.Os}}/{{.Architecture}} {{.Size}}'
done
if [ "$no_cache" -eq 1 ]; then
  echo "PASS: no-cache ARM64 images built; Raccoon static inspection passed"
else
  echo "PASS: ARM64 images built; Raccoon static inspection passed"
fi
