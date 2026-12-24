import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from check_source import PACKAGES, inspect_source


class SourceChecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.write(".gitignore", "node_modules/\n.env*\n")
        for name in ("app/dashboard/page.tsx", "lib/roles/registry.ts", "lib/supabase/publicConfig.ts"):
            self.write(name, "fixture")
        packages = {}
        for name in PACKAGES:
            key = "node_modules/" + name
            packages[key] = dict(name=name, version="1")
            self.write(key + "/package.json", json.dumps(packages[key]))
        self.write("package-lock.json", json.dumps(dict(packages=packages)))
        self.git("add", ".")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "-qm", "fixture")
        self.pin = self.git("rev-parse", "HEAD").strip()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", self.root, *args], text=True)

    def write(self, name, value):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(value)

    def test_complete_stays_held(self):
        self.assertEqual(inspect_source(self.root, self.pin)["gate"], "HOLD")

    def test_partial(self):
        self.git("sparse-checkout", "set", "lib")
        self.assertRaisesRegex(ValueError, "index", inspect_source, self.root, self.pin)

    def test_changed(self):
        self.write("lib/roles/registry.ts", "modified")
        self.assertRaisesRegex(ValueError, "Uncommitted", inspect_source, self.root, self.pin)

    def test_wrong_revision(self):
        self.assertRaisesRegex(ValueError, "revision", inspect_source, self.root, "0"*40)

    def test_environment(self):
        self.write(".env.production.local", "FIXTURE=1")
        self.assertRaisesRegex(ValueError, "Environment", inspect_source, self.root, self.pin)

    def test_old_next(self):
        self.write("node_modules/next/package.json", json.dumps(dict(name="next", version="0")))
        self.assertRaisesRegex(ValueError, "mismatch", inspect_source, self.root, self.pin)

    def test_external_package(self):
        p = self.root / "node_modules/next/package.json"
        p.unlink()
        p.symlink_to(self.root / "package-lock.json")
        self.assertRaisesRegex(ValueError, "External", inspect_source, self.root, self.pin)
