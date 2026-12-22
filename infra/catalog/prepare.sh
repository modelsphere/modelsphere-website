#!/usr/bin/env bash
# Run from a clean, full checkout of the selected model-catalog commit.
set -euo pipefail
exporter=$(cd "$(dirname "$0")" && pwd)/export.py
archive=$1
out=$2
[[ $(git rev-parse HEAD) == "$CATALOG_REVISION" && ! -e site ]]
if [[ -f "$archive" ]]; then
  # Only accept regular files and directories in the original Pages artifact.
  python3 - "$archive" <<'PY'
import sys, tarfile
with tarfile.open(sys.argv[1]) as artifact:
    for member in artifact:
        if not (member.isdir() or member.isfile()):
            raise ValueError(f"Unexpected Pages archive member: {member.name}")
        artifact.extract(member, "site", filter="data")
PY
else
  # Pages artifacts expire. Rebuild only the exact upstream revision that passed Pages.
  HUSKY=0 npm ci --no-audit --no-fund
  PUBLISHED_INDEX=none npm run build:site
fi
python3 "$exporter"
mkdir -p "$out"
tar -C site -cf "$out/catalog.tar" .
