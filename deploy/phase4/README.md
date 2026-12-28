# Compose deployment

The supported deployment combines the repository-root `compose.yaml` with `deploy/phase4/compose.yaml`. Both use the same Compose Project name and environment file. The Project name isolates the four services, network, and named data volumes from other Compose Projects.

The overlay builds a MongoDB image from the fixed base digest, creates a dedicated application account with `readWrite` limited to the configured database, adds the MongoDB config volume, and injects the four explicitly selected Image tags. The Login Plugin remains disabled.

## Build

```sh
sh deploy/phase4/build-images.sh --tag-suffix "$IMAGE_TAG" --context-dir "$BUILD_CONTEXT"
```

The script builds four `linux/arm64` Images and refuses to overwrite any target tag. It verifies the Raccoon and BlueLight pins and generated context before building. Docker build cache is enabled by default; `--no-cache` disables it.

## Initialize and start

Create an environment file outside the repository with `init-env.sh`, using a unique Project name and unused loopback ports. The script creates random runtime values, uses mode `0600`, and refuses to overwrite the output file. Then validate and start using both Compose files:

```sh
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml config --quiet
docker compose -p "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f compose.yaml -f deploy/phase4/compose.yaml up -d --no-build
```

Four services should become healthy: `mongodb`, `raccoon`, `api`, and `frontend`. The frontend and browser-facing Raccoon viewer ports bind to `127.0.0.1`; the API and database ports are not published to the host.

## Validation tools

- `../raccoon/verify.py`: checks the pinned upstream source, Gitlinks, licenses, patches, and overlays.
- `../raccoon/prepare_context.py`: verifies the fixed SHA-256 manifest and emits an allowlisted Raccoon Build Context.
- `../raccoon/inspect_image.py`: inspects the built Raccoon Image and its layers.
- `../../tests/validate_workflow.py`: creates synthetic JPEGs and exercises upload, UID grouping, Study search, QIDO-RS, and WADO-RS.
- `verify_persistence.py`: compares synthetic DICOM hashes before and after restarting this Project.

Only synthetic data belongs in this environment. `docker compose down` removes this Project's containers and network while retaining its named volumes. Use `down -v` only when intentionally deleting this Project's test data; do not use global cleanup commands.
