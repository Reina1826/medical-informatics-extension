# Third-Party Notices

## Scope

This is a source-only repository. It does not publish Docker Images, `node_modules`, Python wheels, database files, Volumes, generated DICOM, or patient images. A Docker build downloads and packages additional components; those build/runtime components are identified separately below and are not relicensed by the root `LICENSE`.

The root MIT license applies only to original project-authored material where Reina1826 has the necessary rights. It does not replace upstream licenses. The `deploy/raccoon/overlay/` and `deploy/raccoon/patches/` files modify or extend Raccoon and BlueLight; retain the upstream notices for those derivative files. The exact upstream license texts are preserved in `deploy/raccoon/licenses/` and checked against the fixed Submodule commits by `deploy/raccoon/verify.py`.

## Source and assets directly referenced by this repository

| Component | Version / source | License and use |
| --- | --- | --- |
| Raccoon | `cylab-tw/raccoon`, commit `5bd8f08d42f56c33287ce9f4632548f36a03174b` | MIT. PACS service and DICOMweb endpoints. Preserve `deploy/raccoon/licenses/Raccoon.LICENSE`. |
| BlueLight | `cylab-tw/bluelight`, nested commit `dcabc2bba2908471aa8ab5c8a090c0d1e9ba6273` | MIT. Browser DICOM viewer. Preserve `deploy/raccoon/licenses/BlueLight.LICENSE`. The Viewer toolbar PNGs are upstream assets used by the Viewer. |
| Font Awesome Free | 5.15.1, distributed within the Raccoon Submodule at `public/css/font-awesome/` and `public/css/webfonts/` | The CSS/code is MIT; web fonts are SIL OFL 1.1; icons are CC BY 4.0. The CSS header identifies Font Awesome and its licensing page. Keep that header and this notice when redistributing built assets. [Upstream source and license](https://github.com/FortAwesome/Font-Awesome/tree/5.15.1), [license](https://fontawesome.com/license/free). |

Raccoon `public/images/xray.jpg` and `xhand.jpg` remain present in the public upstream Submodule checkout, so recursive initialization may retrieve them. They are not used by this project and the fixed build-context exporter excludes all JPEG files; the final Raccoon Image is also guarded by a JPEG/DICOM block. These files are not copied into the root repository as blobs or into public documentation. Their pixels were not inspected.

The unused Vite template `hero.png`, React/Vite SVGs, `icons.svg`, and Vite template `favicon.svg` are excluded from the public candidate. No replacement images or logos are added.

## Build-time and runtime components (not directly redistributed here)

The following components may be downloaded or included when a user builds an Image. Their presence in a Dockerfile, Compose file, or package lock does not mean the binary has been included in this source repository. A complete Image SBOM and Image redistribution review are outside this release scope.

| Component | Version / source | Actual use and license status |
| --- | --- | --- |
| Frontend Node build image | `node:24-alpine`, pinned by digest in `frontend/Dockerfile` | Build stage for React/Vite. Docker Official Image; no image is published here. |
| Nginx runtime image | `nginx:stable-alpine`, pinned by digest in `frontend/Dockerfile` | Serves the compiled frontend. Final image contains the generated frontend bundle, not the build toolchain. |
| API Node image | `node:24-bookworm-slim`, pinned by digest in `api/Dockerfile` | Runs the Node.js upload/query API. DCMTK is installed from Debian Bookworm APT; its exact resolved package build is not pinned by this repository. |
| Raccoon Node image | `node:14-bullseye-slim`, pinned by digest in `deploy/raccoon/Dockerfile` | Legacy Raccoon runtime and native build stage. A dated Debian Bullseye snapshot is used. |
| MongoDB Community Server | `mongo:4.2`, pinned by digest in `compose.yaml` and `deploy/phase4/mongodb/Dockerfile` | Database service. MongoDB states Community Server versions released after 2018-10-16 use SSPL; this release does not redistribute the image. Users redistributing an Image or offering MongoDB as a service need a separate license review. [MongoDB licensing](https://www.mongodb.com/legal/licensing/community-edition), [SSPL FAQ](https://www.mongodb.com/legal/licensing/server-side-public-license/faq). |
| PM2 | 5.4.3 from npm lockfile | Process manager included in the Raccoon runtime Image. The package and `@pm2/agent` 2.0.4 are identified as AGPL-3.0 in the runtime dependency audit. Preserve the license and corresponding source obligations if redistributing that Image. [GNU AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html). |
| `cli-tableau` | 2.0.1 from PM2 lockfile | Transitive PM2 package; the lockfile has no license metadata for this entry. Verify the exact npm package license before Image redistribution. |
| Raccoon Node dependencies | Resolved by the pinned Raccoon `package-lock.json` (upstream commit above) | Used by Raccoon. The upstream lock has no SPDX license field for every package; full license-level Runtime SBOM remains separate work. |
| Python packages | Pinned in `deploy/raccoon/python-constraints.txt` and the pinned upstream requirements file; fetched from PyPI during the Raccoon build | Used by the Raccoon image and its DICOM/image processing paths. Pins include Flask 2.0.2, pydicom 2.2.2, Pillow 9.0.1, highdicom 0.14.0, matplotlib 3.5.1, NumPy 1.23.5, and OpenCV 4.5.5.62. The latter is yanked/deprecated upstream. The ARM64 build disables `python-gdcm`; the GDCM path is not verified. Per-package license inventory is part of the deferred Runtime SBOM. |
| DCMTK | Debian Bookworm APT package for the API Image; commands used are `img2dcm` and `dcmdump` | The upstream source uses a BSD-style license, with separate notices for some modules and optional external libraries. It converts JPEG files to DICOM and reads back identifiers. The exact Debian package revision is resolved at build time rather than pinned here; inspect that package's copyright metadata before Image redistribution. [Upstream copyright](https://github.com/DCMTK/dcmtk/blob/master/COPYRIGHT). |
| GNU libiconv | 1.16 source tarball from MacPorts `distfiles`, SHA-256 pinned in `deploy/raccoon/Dockerfile` | The libiconv/libcharset libraries are LGPL-2.0-or-later; the installed `iconv` command is GPL-3.0-or-later. The Raccoon Image build copies `COPYING.LIB`, but this source-only release does not redistribute the Image. Before Image redistribution, confirm the GPL notice and corresponding-source obligations for the installed command as well as the library. [GNU libiconv licensing](https://www.gnu.org/software/libiconv/). |
| Frontend npm packages | Versions locked in `frontend/package-lock.json`; package source comes from npm | React 19.3.0 and React DOM 19.3.0 are bundled by the frontend build; Vite 8.3.3 and other tools are build-stage dependencies. Lockfile license metadata is recorded, but the resulting Image is not distributed by this source release. |

Other Debian packages, Node transitive dependencies, Python wheels, native libraries, and base-image contents are installed from the pinned or configured package sources in the Dockerfiles. This table is a source-release notice, **not** a complete Runtime SBOM or a declaration that every Image redistribution condition has been satisfied.
