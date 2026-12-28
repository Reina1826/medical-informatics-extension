# Upstream sources and local changes

The source repository records upstream code as public Git submodules. The root Gitlink and nested BlueLight Gitlink are fixed to these public revisions:

| Source | Fixed revision | License notice |
| --- | --- | --- |
| [cylab-tw/raccoon](https://github.com/cylab-tw/raccoon) | `5bd8f08d42f56c33287ce9f4632548f36a03174b` | MIT; preserve `deploy/raccoon/licenses/Raccoon.LICENSE` unchanged. |
| [cylab-tw/bluelight](https://github.com/cylab-tw/bluelight) | `dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273` | MIT; preserve `deploy/raccoon/licenses/BlueLight.LICENSE` unchanged. |

The copies in `licenses/` are verified byte-for-byte against the LICENSE files at those revisions by `verify.py`. The top-level project MIT license applies only to original project-authored material where Reina1826 holds the necessary rights; it does not replace either upstream license.

## Patch and overlay map

| File | Upstream path | Purpose |
| --- | --- | --- |
| `patches/raccoon.patch` | Raccoon Dockerfile, package metadata, requirements | Reproducible legacy build inputs and ARM64 dependency selection. |
| `overlay/raccoon/server.js` | Raccoon `server.js` | Retains the required runtime configuration while requiring an independently supplied session secret. |
| `patches/bluelight.patch` | BlueLight start page and `readsome.js` | Adds the series paging controls and refreshes the visible instance count. |
| `overlay/bluelight/scripts/series-pager.js` | New project file | Previous/next controls and keyboard navigation within the selected Series. |
| `overlay/bluelight/css/series-pager.css` | New project file | Paging control styles. |
| `overlay/bluelight/data/config.json.in` | BlueLight runtime configuration template | Public browser origin is rendered during context assembly; token fields remain empty. |
| `overlay/raccoon/routes.js` | Raccoon route module | Replaces the upstream route file so deleted-line secrets are not carried in a patch. |
| `overlay/raccoon/utils/jwt-secrets.js` | New project file | Validates separate runtime JWT secrets before server startup. |

`baseline.json` stores the reviewed upstream file digests and diff summary. `build-manifest.json` fixes SHA-256 values for all custom inputs used by the context builder and verifier. Neither file is an automatic approval mechanism: a mismatch stops the build.

## Sample-image boundary

The Raccoon Submodule contains upstream files named `public/images/xray.jpg` and `public/images/xhand.jpg`. Recursive initialization retrieves the upstream tree and may place those files in a local checkout. This project does not refer to them; the context exporter does not allow `.jpg`/`.jpeg`, and its final byte-level gate rejects them. They are therefore not in the generated build context or project-built Raccoon Image. No image pixels are inspected or reproduced in this repository's documentation.

## Runtime configuration

The Raccoon and BlueLight code runs in an ARM64 demonstration configuration. The Login Plugin remains disabled. Core JWT and Express session values are supplied at runtime using separate secrets; none belong in the repository, Docker build arguments, Image layers, or generated public files. The Docker Compose application account has `readWrite` only on the configured application database.

See [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) for Font Awesome and build-time dependency notices, and [BUILD.md](BUILD.md) for the allowlisted context workflow.
