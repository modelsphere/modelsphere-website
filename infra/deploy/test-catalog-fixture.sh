#!/usr/bin/env bash
# Build a small, offline catalog package with distinct source, data and history commits.
set -euo pipefail
package=$1
revision=$2
history=$3
mkdir -p "$package"
python3 - "$package" "$revision" "$history" <<'PY'
import hashlib
import json
import sys
import tarfile
from pathlib import Path
from tempfile import TemporaryDirectory

package, revision, history = sys.argv[1:]
commit = "2" * 40
site = "https://modelsphere.tech/model-catalog/"
files = {}

def write(name, data):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    files[name] = "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()
    return files[name]

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    recipe = "models/example/gpu.yaml"
    report = "models/example/report.html"
    digest = write(f"raw/{history}/{recipe}", "version: 1\n")
    write(f"raw/{history}/{report}", "<html>older report</html>")
    # Exercise gzip above the raw catalog's 1 KiB threshold through the HTTPS ingress.
    current = "<html><body>" + "<p>current report</p>" * 100 + "</body></html>"
    write(f"raw/{commit}/{report}", current)
    write(report, current)
    write("index.html", "<html>catalog</html>")
    variant = {"commit": history, "digest": digest, "path": recipe, "history": "models/example/gpu.history.json"}
    write(variant["history"], {"path": recipe, "revisions": [variant]})
    write("index-v2.json", {"commit": commit, "site": site, "raw": site + "raw/",
                            "models": [{"name": "example", "variants": [variant], "reports": ["report.html"]}]})
    write("manifest.json", {"revision": revision, "commit": commit, "files": files})
    with tarfile.open(Path(package) / "catalog.tar", "w") as archive:
        for name in files:
            archive.add(root / name, arcname=name)
PY
