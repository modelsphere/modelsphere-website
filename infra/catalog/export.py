#!/usr/bin/env python3
"""Run in a full model-catalog checkout with its clean Pages output in site/."""
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

SITE = Path("site")
URL = "https://modelsphere.tech/model-catalog/"
MODEL = r"models/[a-z0-9][a-z0-9._-]*/[A-Za-z0-9._-]+\."


def require(ok, message):
    if not ok:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(["git", *args])


def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()


def write_json(path, obj):
    # Replace the directory entry so hard-linked history files keep their original bytes.
    with tempfile.TemporaryDirectory(dir=path.parent) as directory:
        tmp = Path(directory) / path.name
        tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        os.replace(tmp, path)


def export():
    require(git("rev-parse", "--is-shallow-repository").strip() == b"false", "need full git history")
    head = git("rev-parse", "HEAD").decode().strip()
    for directory in (SITE, SITE / "models", SITE / "assets"):
        require(not directory.is_symlink() and directory.is_dir(), f"invalid directory: {directory}")
    require(not (SITE / "raw").exists() and not (SITE / "manifest.json").exists(), "expected a clean Pages site")
    by_digest = {}
    files = {}
    for path in SITE.rglob("*"):
        require(not path.is_symlink(), f"unexpected symlink {path}")
        if path.is_dir():
            continue
        require(path.is_file(), f"unexpected file type: {path}")
        key = path.relative_to(SITE).as_posix()
        files[key] = digest(path.read_bytes())
        by_digest[files[key]] = path
    for key in ("index.html", "index.json", "index-v2.json"):
        require(key in files and (SITE / key).stat().st_size, f"missing or empty file: {key}")
    require(any(key.startswith("assets/") for key in files), "missing Pages assets")
    commits = git("rev-list", "--first-parent", "HEAD", "--", "models", "catalog.yaml").decode().splitlines()
    index = json.loads((SITE / "index-v2.json").read_bytes())
    require(commits and index["commit"] == commits[0], "Pages data does not match the checked-out revision")

    def emit(commit, rel, body, expected=None):
        key = f"raw/{commit}/{rel}"
        target = SITE / key
        value = digest(body)
        require(expected is None or value == expected, f"digest mismatch: {key}")
        target.parent.mkdir(parents=True, exist_ok=True)
        if value in by_digest:
            os.link(by_digest[value], target)
        else:
            target.write_bytes(body)
            by_digest[value] = target
        files[key] = value

    # All history files, including recipes no longer in the live index.
    revisions = {}
    data_commits = set(commits)
    for path in SITE.glob("models/*/*.history.json"):
        doc = json.loads(path.read_bytes())
        rel = doc["path"]
        require(re.fullmatch(MODEL + "yaml", rel) and
                SITE / (rel[:-5] + ".history.json") == path, f"invalid history: {path}")
        for row in doc["revisions"]:
            sha = row["commit"]
            require(sha in data_commits, f"invalid commit: {sha}")
            require(isinstance(row["digest"], str), f"missing digest: {rel}")
            revisions[sha, rel] = row["digest"]

    # A report uses the selected index's commit, not its recipe's commit.
    # Keep old indexes (including the website baseline) usable. Read each blob
    # only once and use tar hardlinks for identical contents at different URLs.
    reports = {}
    for sha in commits:
        for line in git("ls-tree", "-rz", sha, "--", "models").split(b"\0"):
            if not line.endswith(b".html"):
                continue
            info, raw = line.split(b"\t", 1)
            mode, kind, oid = info.split()
            rel = raw.decode()
            if kind == b"blob" and mode in (b"100644", b"100755") and re.fullmatch(MODEL + "html", rel):
                reports.setdefault(oid.decode(), []).append((sha, rel))

    with subprocess.Popen(["git", "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        def blob(spec):
            proc.stdin.write((spec + "\n").encode())
            proc.stdin.flush()
            header = proc.stdout.readline().split()
            require(len(header) == 3 and header[1] == b"blob", f"missing blob: {spec}")
            size = int(header[2])
            body = proc.stdout.read(size)
            require(len(body) == size and proc.stdout.read(1) == b"\n", f"truncated blob: {spec}")
            return body

        for (sha, rel), expected in revisions.items():
            emit(sha, rel, blob(f"{sha}:{rel}"), expected)
        for oid, paths in reports.items():
            body = blob(oid)
            for sha, rel in paths:
                emit(sha, rel, body)
        proc.stdin.close()
        require(proc.wait() == 0, "git cat-file failed")

    for key in ("index.json", "index-v2.json"):
        index = json.loads((SITE / key).read_bytes())
        index["site"] = URL
        if key == "index-v2.json":
            index["raw"] = URL + "raw/"
            for model in index["models"]:
                for variant in model["variants"]:
                    rel = variant["path"]
                    require(revisions.get((variant["commit"], rel)) == variant["digest"] == files.get(rel),
                            f"missing or inconsistent current recipe: {rel}")
                for report in model["reports"]:
                    rel = f"models/{model['name']}/{report}"
                    require(files[f"raw/{index['commit']}/{rel}"] == files[rel], f"bad report {rel}")
        write_json(SITE / key, index)
        files[key] = digest((SITE / key).read_bytes())

    require(revisions and reports and index["models"], "empty catalog")
    write_json(SITE / "manifest.json", {"revision": head, "commit": index["commit"], "files": files})
    print(f"{head}: {len(revisions)} YAML revisions, {sum(map(len, reports.values()))} report URLs, "
          f"{len(reports)} report blobs, {len(files)} files")


if __name__ == "__main__":
    export()
