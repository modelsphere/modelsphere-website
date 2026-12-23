"""Exercise the exporter from an independent Git checkout, like the workflow."""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

EXPORT = Path(__file__).resolve().with_name("export.py")
MODEL = "models/example"
RECIPE = MODEL + "/gpu.yaml"
RETIRED = MODEL + "/retired.yaml"
REPORT = MODEL + "/_benchmark.html"


def digest(path):
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


class ExportTest(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(
            ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org",
             "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", *args],
            cwd=self.repo,
        ).decode().strip()

    def commit(self, subject):
        self.git("add", "-A")
        self.git("commit", "-qm", subject)
        return self.git("rev-parse", "HEAD")

    def write_json(self, name, data):
        (self.site / name).write_text(json.dumps(data) + "\n", encoding="utf-8")

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = Path(temp.name)
        self.git("init", "-q")
        (self.repo / MODEL).mkdir(parents=True)
        (self.repo / REPORT).write_text("<html>report</html>")
        (self.repo / RECIPE).write_text("version: 1\n")
        (self.repo / RETIRED).write_text("version: old\n")
        self.first = self.commit("initial data")
        retired = {"commit": self.first, "path": RETIRED, "digest": digest(self.repo / RETIRED)}
        (self.repo / RETIRED).unlink()
        self.data = self.commit("retire one recipe")
        (self.repo / "README.md").write_text("documentation only")
        self.head = self.commit("new build, unchanged data")

        self.site = self.repo / "site"
        shutil.copytree(self.repo / "models", self.site / "models")
        (self.site / "assets").mkdir()
        (self.site / "assets/index.js").write_text("/* placeholder */")
        (self.site / "index.html").write_text("<html>catalog</html>")
        current = {"commit": self.first, "path": RECIPE, "digest": digest(self.site / RECIPE)}
        for row in (current, retired):
            self.write_json(row["path"][:-5] + ".history.json", {"path": row["path"], "revisions": [row]})
        self.index = {"commit": self.data, "repo": "https://github.com/modelsphere/model-catalog",
                      "models": [{"name": "example", "variants": [current], "reports": ["_benchmark.html"]}]}
        self.write_json("index.json", {})
        self.write_json("index-v2.json", self.index)

    def run_export(self, error=None):
        p = subprocess.run([sys.executable, str(EXPORT)], cwd=self.repo, capture_output=True, text=True)
        if error is None:
            self.assertEqual(p.returncode, 0, p.stderr)
        else:
            self.assertNotEqual(p.returncode, 0)
            self.assertIn(error, p.stderr)
            self.assertFalse((self.site / "manifest.json").exists())

    def test_export(self):
        # Existing hard links must not be overwritten when the indexes are rewritten.
        other = self.site / "backup.json"
        os.link(self.site / "index.json", other)
        self.run_export()
        self.assertEqual(other.read_text(), "{}\n")
        raw = self.site / "raw"
        self.assertEqual((raw / self.first / RETIRED).read_bytes(), b"version: old\n")
        self.assertTrue((raw / self.first / RECIPE).samefile(self.site / RECIPE))
        self.assertTrue((raw / self.first / REPORT).samefile(raw / self.data / REPORT))
        self.assertTrue((raw / self.data / REPORT).samefile(self.site / REPORT))
        index = json.loads((self.site / "index-v2.json").read_bytes())
        self.assertEqual(index["repo"], self.index["repo"])
        self.assertEqual(index["site"], "https://modelsphere.tech/model-catalog/")
        self.assertEqual(index["raw"], index["site"] + "raw/")
        self.assertEqual(json.loads((self.site / "index.json").read_bytes())["site"], index["site"])
        manifest = self.site / "manifest.json"
        files = {p.relative_to(self.site).as_posix(): digest(p)
                 for p in self.site.rglob("*") if p.is_file() and p != manifest}
        self.assertEqual(json.loads(manifest.read_bytes()),
                         {"revision": self.head, "commit": self.data, "files": files})

    def test_wrong_pages_commit(self):
        self.write_json("index-v2.json", dict(self.index, commit=self.first))
        self.run_export("Pages data does not match")

    def test_tampered_recipe(self):
        (self.site / RECIPE).write_text("version: changed\n")
        self.run_export("inconsistent current recipe")

    def test_tampered_history(self):
        self.write_json(MODEL + "/retired.history.json",
                        {"path": RETIRED, "revisions": [{"commit": self.first, "digest": "wrong"}]})
        self.run_export("digest mismatch")

    def test_symlink(self):
        (self.site / "index-v2.json").unlink()
        (self.site / "index-v2.json").symlink_to("index.json")
        self.run_export("unexpected symlink")

    def test_missing_assets(self):
        shutil.rmtree(self.site / "assets")
        self.run_export("invalid directory")


if __name__ == "__main__":
    unittest.main()
