#!/bin/sh
set -eu
: "${VIEWER_ORIGIN:?Set VIEWER_ORIGIN to the browser-accessible PACS origin}"
node /nodejs/raccoon/render-viewer.cjs
exec "$@"
