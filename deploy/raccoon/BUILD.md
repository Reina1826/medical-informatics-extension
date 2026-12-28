# Raccoon Build Context

Run these commands from the repository root. The Raccoon and nested BlueLight submodules must be checked out at the SHAs recorded in [SOURCES.md](SOURCES.md). `verify.py` checks both revisions, the nested Gitlink, upstream license copies, patch baselines, and the replayed overlays.

```sh
python3 -B deploy/raccoon/verify.py --source vendor/raccoon
build_root="$(mktemp -d "${TMPDIR:-/tmp}/jpeg-to-pacs-context.XXXXXX")"
context="$build_root/raccoon"
python3 -B deploy/raccoon/prepare_context.py "$context" > "$build_root/inventory.txt"
```

The generated manifest is fixed in `build-manifest.json`. Any missing file, SHA-256 mismatch, or upstream revision mismatch stops context generation. The manifest is not automatically refreshed. Review and intentionally update it only when the project owner accepts a new source revision.

The exporter reads Git objects from the pinned public submodules, applies the reviewed patch and overlay files, and exports only runtime paths. A final byte-level check blocks credentials, DICOM files, JPEG files, backup files, private keys, logs, hidden paths, and known upstream credential values. The printed inventory contains each build-context file and its SHA-256.

The Raccoon submodule contains public upstream sample files named `xray.jpg` and `xhand.jpg`. Recursive Submodule initialization may retrieve them locally. They are not referenced by this project and are excluded by both the build-context allowlist and the final sensitive-file check; they are not copied into the generated context or the Raccoon Image. Their image pixels are not part of the release review.

To build all four ARM64 Images, follow the isolated Project, Image tag, port, and environment-file steps in the root README. Images and runtime data are not distributed by this source repository. Do not pass the entire submodule or repository root as the Raccoon build context.
