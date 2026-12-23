"""Offline T01 contract tests. Never start services or use hosted credentials."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from t01_release import API, TARGET, CANDIDATE, PREVIOUS, collect, digest, fingerprint, preflight


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.env = dict(CANDIDATE=CANDIDATE, PREVIOUS=PREVIOUS, GITHUB_SHA="b"*40,
                        GITHUB_RUN_ATTEMPT="1", GITHUB_RUN_ID="123",
                        GITHUB_REPOSITORY="sgwalton87/playbook-platform",
                        GITHUB_REF="refs/heads/qa/combined-559-dec22", GITHUB_EVENT_NAME="push",
                        RUNNER_ENVIRONMENT="github-hosted", T01_APPROVED_TARGET_SHA256=digest(TARGET))
        self.put("t01-target", (API+"\n")*3)
        self.put("t01-restores", (PREVIOUS+"\n"+CANDIDATE+"\n")*2)
        names = ["production_identity", "missing_config", "unapproved_target"] + list("abcdef")
        checks = {name:dict(before=digest(name), after=digest(name), proof=digest([name]),
                            writes=0, denied=True) for name in names}
        self.guard = dict(candidate=CANDIDATE,harness="b"*40,run="123",attempt=1,
                          negative_checks=9,target_denials=checks)
        self.put("t01-denials.json",json.dumps(self.guard))
        for slot in ("candidate","previous"):
            self.put(slot+".hash",digest(slot))
            self.put(slot+".tar","fictional archive "+slot)
            self.put(slot+".tar.sha256",fingerprint(self.root/(slot+".tar"))+"  archive")
            self.put(slot+"-build.log","fictional private log "+slot)
            self.put(slot+".loghash",fingerprint(self.root/(slot+"-build.log")))

    def put(self, name, value):
        (self.root/name).write_text(value)

    def test_match(self):
        receipt = collect(self.env,self.root)
        self.assertEqual(receipt.pop("evidence_hash"),digest(receipt))
        self.assertEqual(receipt["artifact"],fingerprint(self.root/"candidate.tar"))
        self.assertEqual(receipt["build_log_sha256"],fingerprint(self.root/"candidate-build.log"))
        self.assertEqual(receipt["approved_target_sha256"],receipt["resolved_target_sha256"])
        self.assertEqual(receipt["environment"],"isolated-hosted")
        for private in (API,"fictional","private log",str(self.root)):
            self.assertNotIn(private,json.dumps(receipt))

    def test_approval(self):
        for field,value in [("T01_APPROVED_TARGET_SHA256",""),("T01_APPROVED_TARGET_SHA256","0"*64),
                            ("RUNNER_ENVIRONMENT","other"),("CANDIDATE",PREVIOUS),
                            ("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/main")]:
            with self.subTest(field=field), self.assertRaises(ValueError):
                preflight(dict(self.env,**{field:value}))

    def test_mismatch(self):
        for name,value in [("candidate.tar","changed"),("previous.tar","changed"),
                           ("candidate-build.log","changed"),("candidate.hash",digest("previous")),
                           ("t01-target","https://example.invalid\n"+(API+"\n")*2),
                           ("t01-restores",CANDIDATE),("t01-denials.json",json.dumps(dict(self.guard,run="999")))]:
            original = (self.root/name).read_text()
            self.put(name,value)
            with self.subTest(name=name), self.assertRaises(ValueError):
                collect(self.env,self.root)
            self.put(name,original)

    def test_fallback_even_with_matching_digest(self):
        self.put("candidate-build.log","Using the canonical Playbook OS public project configuration")
        self.put("candidate.loghash",fingerprint(self.root/"candidate-build.log"))
        with self.assertRaisesRegex(ValueError,"fallback"):
            collect(self.env,self.root)

    def test_guard_write(self):
        self.guard["target_denials"]["missing_config"]["writes"]=1
        self.put("t01-denials.json",json.dumps(self.guard))
        with self.assertRaisesRegex(ValueError,"denial"):
            collect(self.env,self.root)


if __name__ == "__main__":
    unittest.main()
