"""Offline contract tests. Put approved harness scripts/qa on PYTHONPATH."""
import json
import unittest
import zipfile

import verify_t01_archive as validate
from registry import digest


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        import test_t01_release as fixture
        self.fixture = f = fixture.ReleaseTest("test_match")
        f.setUp()
        self.addCleanup(f.doCleanups)
        f.env["GITHUB_SHA"] = validate.HARNESS
        f.guard.update(harness=validate.HARNESS, scope="pre-start synthetic guard only",
                       target_denials=dict(zip(sorted(validate.GUARDS), f.guard["target_denials"].values())))
        f.put("t01-denials.json", json.dumps(f.guard))
        self.record = fixture.collect(f.env, f.root)
        self.job = dict(id=123, repository=dict(full_name=validate.REPO),
                        head_repository=dict(full_name=validate.REPO), head_sha=validate.HARNESS,
                        head_branch="qa/combined-559-dec22", event="push", run_attempt=1,
                        status="completed", conclusion="success", path=".github/workflows/t01-isolated.yml")
        self.identity = dict(sha=fixture.CANDIDATE, previous=fixture.PREVIOUS, environment="isolated-hosted")
        self.archive = f.root / "synthetic.zip"
        self.pack()

    def pack(self):
        with zipfile.ZipFile(self.archive, "w") as z:
            z.write(self.fixture.root / "t01-denials.json", "t01-denials.json")
            z.writestr("t01-release.json", json.dumps(self.record))
        self.artifact = dict(id=1234, expired=False, name="t01-evidence-123-1",
                             workflow_run=dict(id=123, head_sha=validate.HARNESS),
                             size_in_bytes=self.archive.stat().st_size,
                             digest="sha256:" + validate.fingerprint(self.archive.read_bytes()))

    def check(self):
        return validate.verify(self.identity, self.archive, self.job, self.artifact)

    def change(self, **fields):
        self.record.update(fields)
        self.record.pop("evidence_hash")
        self.record["evidence_hash"] = digest(self.record)
        self.pack()

    def test_holds_even_on_match(self):
        result = self.check()
        self.assertEqual(result["guards"], 9)
        self.assertTrue(result["status"].startswith("HOLD"))

    def test_wrong_target(self):
        self.change(resolved_target_sha256="f"*64)
        with self.assertRaisesRegex(ValueError, "target"):
            self.check()

    def test_changed_archive(self):
        self.artifact["digest"] = "sha256:" + "0"*64
        with self.assertRaisesRegex(ValueError, "GitHub artifact"):
            self.check()

    def test_second_attempt(self):
        self.job["run_attempt"] = 2
        with self.assertRaisesRegex(ValueError, "hosted run"):
            self.check()

    def test_no_original_checks(self):
        self.record.pop("registry_checks")
        self.change()
        with self.assertRaisesRegex(ValueError, "original log"):
            self.check()

    def test_changed_log_after_collection(self):
        self.change(build_log_sha256="f"*64)
        with self.assertRaisesRegex(ValueError, "artifact identity"):
            self.check()

    def test_changed_guard_set(self):
        checks = self.fixture.guard["target_denials"]
        checks["other"] = checks.pop("missing_permission")
        data = json.dumps(self.fixture.guard)
        self.fixture.put("t01-denials.json", data)
        self.change(guards_sha256=validate.fingerprint(data.encode()))
        with self.assertRaisesRegex(ValueError, "guard scope"):
            self.check()


if __name__ == "__main__":
    unittest.main()
