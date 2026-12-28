# JPEG to PACS

[繁體中文](README.zh-TW.md) | English

**Author:** Reina1826
**Purpose:** An educational technical demonstration originating from a university medical informatics course.

JPEG to PACS demonstrates a browser workflow that converts JPEG files to DICOM, stores them in Raccoon PACS, searches studies, and opens images in the BlueLight viewer.

> **Educational use only.** Use synthetic or explicitly authorized de-identified test images and fictional metadata. Do not use real patient data. This project has not been validated for clinical use and is not suitable for clinical deployment or exposure to the public Internet.

## Features

- Upload 1–10 JPEGs per request; 20 MiB per image and 100 MiB per batch.
- Convert JPEG to DICOM with DCMTK `img2dcm` and store each instance through DICOMweb STOW-RS.
- Create a new Study and Series, create a Series in an existing Study, or append instances to an existing Series.
- Search Studies by Patient ID, Patient Name, date range, Modality, or Study Instance UID.
- Open a Study in BlueLight. The browser retrieves image metadata through QIDO-RS and DICOM instances through WADO-RS.
- Browse the selected Series with previous/next controls and keyboard arrows.

## Architecture

The four Compose services are MongoDB, Raccoon PACS, the Node.js API, and an Nginx-served React frontend. The browser sends uploads and Study queries through Nginx to the API. The API uses DCMTK, then sends DICOM instances to Raccoon with STOW-RS. BlueLight runs in the browser and reads from Raccoon directly using QIDO-RS and WADO-RS.

See [Architecture](docs/ARCHITECTURE.md) for the data flow, UID grouping, Viewer behavior, and storage boundaries.

## Requirements and platform

- Docker Engine, Compose, Buildx, Git with Submodule support, and Python 3.9 or newer.
- A working `linux/arm64` Buildx builder. Only ARM64 has been validated; AMD64 is not claimed as supported.
- Network access to the public Raccoon and BlueLight Submodules, base Images, and build dependencies.
- Python Pillow for the synthetic workflow test.

The API Image obtains DCMTK from Debian Bookworm APT, so that package revision can change over time. The Raccoon Image uses a pinned legacy toolchain and Python dependency set. A successful build is not a bit-for-bit reproducibility or security certification.

## Build and start

The commands below create a new Compose Project, random runtime credentials, unique Image tags, loopback-only host ports, and project-scoped named volumes. Keep the environment file outside the repository. If a port is already in use, choose two unused ports.

```sh
git clone --recurse-submodules https://github.com/Reina1826/medical-informatics-extension.git
cd medical-informatics-extension

# For an existing clone with an uninitialized Submodule:
if [ ! -e vendor/raccoon/.git ]; then
  git submodule update --init --recursive -- vendor/raccoon
fi
git submodule status --recursive

PROJECT_NAME=jpeg-to-pacs-demo
IMAGE_TAG="local-$(date +%Y%m%d%H%M%S)"
FRONTEND_PORT=18482
RACCOON_PORT=18483
CONFIG_DIR="$HOME/.config/$PROJECT_NAME"
ENV_FILE="$CONFIG_DIR/runtime.env"
mkdir -p "$CONFIG_DIR"
chmod 700 "$CONFIG_DIR"

sh deploy/phase4/init-env.sh "$ENV_FILE" \
  --project-name "$PROJECT_NAME" \
  --image-tag "$IMAGE_TAG" \
  --frontend-port "$FRONTEND_PORT" \
  --raccoon-port "$RACCOON_PORT"

python3 -B deploy/raccoon/verify.py --source vendor/raccoon
BUILD_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-build.XXXXXX")"
BUILD_CONTEXT="$BUILD_ROOT/raccoon-context"
python3 -B deploy/raccoon/prepare_context.py "$BUILD_CONTEXT" > "$BUILD_ROOT/inventory.txt"
sh deploy/phase4/build-images.sh \
  --tag-suffix "$IMAGE_TAG" \
  --context-dir "$BUILD_CONTEXT"
rm -rf "$BUILD_ROOT"

docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml config --quiet
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml up -d --no-build
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml ps
```

The four services should become healthy: `mongodb`, `raccoon`, `api`, and `frontend`.

- Web UI: <http://127.0.0.1:18482>
- BlueLight entry point: <http://127.0.0.1:18483/html/BL/bluelight/html/start.html>

If you change either port, use the new value in the browser URL and test commands. The API and database ports are not published to the host. The Raccoon viewer port is loopback-bound because BlueLight requests QIDO-RS and WADO-RS directly from the browser.

## Use the workflow

1. Open the Web UI and provide fictional Patient Name, Patient ID, and Study Date values.
2. Select one or more synthetic or authorized JPEG files and submit the upload.
3. Choose whether to create a Study, add a Series to an existing Study, or append images to an existing Series.
4. Search for the Study and open it in BlueLight.
5. Use the Series list and the pager controls to navigate. See the [User Guide](docs/USER_GUIDE.md) for details.

Each DICOM instance is sent separately. If a batch fails partway through, some instances may already be stored; inspect the success list and retry only missing instances.

## Tests

Run tests only against this isolated Compose Project and synthetic images. The workflow script creates its own synthetic JPEGs:

```sh
TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-test.XXXXXX")"
python3 -m venv "$TEST_ROOT/venv"
"$TEST_ROOT/venv/bin/python" -m pip install Pillow
"$TEST_ROOT/venv/bin/python" tests/validate_workflow.py \
  --base-url "http://127.0.0.1:$FRONTEND_PORT" \
  --viewer-origin "http://127.0.0.1:$RACCOON_PORT" \
  --workdir "$TEST_ROOT/results"
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml restart
python3 -B deploy/phase4/verify_persistence.py \
  --base-url "http://127.0.0.1:$RACCOON_PORT" \
  --manifest "$TEST_ROOT/results/phase3-results.json"
```

The automated workflow covers upload, all three UID grouping scenarios, Study search, QIDO-RS, and WADO-RS. The persistence check compares DICOM SHA-256 values before and after restarting this Project. Results and limitations are recorded in [Validation](docs/VALIDATION.md).

## Stop the Project

```sh
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml down
```

`down` removes this Project's containers and network but keeps its named volumes. `down -v` deletes this Project's MongoDB and DICOM volumes. Use it only when you intend to permanently remove this Project's test data; do not use global Docker cleanup commands.

## Sources and licensing

- [Raccoon](https://github.com/cylab-tw/raccoon), pinned at `5bd8f08d42f56c33287ce9f4632548f36a03174b` (MIT).
- [BlueLight](https://github.com/cylab-tw/bluelight), pinned at `dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273` (MIT).
- Font Awesome Free 5.15.1 is included by Raccoon with separate MIT, SIL OFL 1.1, and CC BY 4.0 terms.
- The root [LICENSE](LICENSE) covers only original project material that Reina1826 is authorized to license. See [Third-Party Notices](THIRD_PARTY_NOTICES.md) for source, build-time components, and license boundaries.

## Known limitations

- ARM64 only; AMD64 and the Python GDCM route have not been validated.
- The Raccoon dependency set includes OpenCV 4.5.5.62, which is yanked/deprecated upstream; a replacement has not been validated for this legacy ARM64 toolchain.
- API DCMTK comes from Debian Bookworm APT without a snapshot pin.
- Login Plugin and full application authentication, authorization, audit, and HTTPS are not enabled.
- A failed batch can leave successfully stored DICOM instances; automatic rollback is not implemented.
- No clinical workflow, regulatory, production security, backup/recovery, or Internet-facing deployment validation is claimed.

This project is a technical learning reference. It is not medical software and must not be used for diagnosis, treatment, or patient care.
