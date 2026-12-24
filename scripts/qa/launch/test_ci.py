"""Offline T02 receipt regressions. No GitHub calls."""
import unittest
from unittest.mock import patch
import check_ci as ci

HEAD = "a" * 40
STAMP = "2026-12-22T12:00:00Z "
LOG = STAMP + "[command]/usr/bin/git log -1 --format=%H\n" + STAMP + HEAD + "\n"
SIGNAL = STAMP + "psql:supabase/tests/certification_failure_canary.sql:6: ERROR:  CERTIFICATION_FAILURE_CANARY"


class ReceiptTests(unittest.TestCase):
    def setUp(self):
        common = dict(name=ci.DB, status="completed", conclusion="success", head_sha=HEAD)
        url = ci.ROOT + "1/job/2"
        repo = dict(full_name=ci.REPO)
        self.run = dict(common, id=1, run_attempt=1, path=".github/workflows/database-certification.yml",
                        repository=repo, head_repository=repo)
        self.check = dict(common, details_url=url, app=dict(slug="github-actions"))
        self.job = dict(common, id=2, run_id=1, run_attempt=1, html_url=url, steps=[
            dict(name=n, status="completed", conclusion="success") for n in ci.REQUIRED[ci.DB][1]])
        self.facts = ci.log_facts(LOG + SIGNAL)

    def blockers(self):
        return ci.inspect(HEAD, ci.DB, ci.REQUIRED[ci.DB], self.check, self.job, self.run, self.facts)["blockers"]

    def test_bound(self):
        self.assertEqual(self.blockers(), [])

    def test_script_echo_does_not_count(self):
        self.facts = ci.log_facts(LOG + STAMP + "echo " + SIGNAL)
        self.assertIn("missing-failure-diagnostic", self.blockers())

    def test_multiple_checkout_lines(self):
        self.facts = ci.log_facts(LOG + LOG + SIGNAL)
        self.assertIn("checkout-unproven", self.blockers())

    def test_merge_is_not_head(self):
        self.facts = ci.log_facts(LOG.replace(HEAD, "b"*40) + SIGNAL)
        self.assertEqual(self.blockers(), ["different-checkout"])

    def test_skipped_canary(self):
        self.job["steps"][1]["conclusion"] = "skipped"
        self.assertIn("incomplete-steps", self.blockers())

    def test_missing_canary(self):
        self.job["steps"].pop(1)
        self.assertIn("missing-or-ambiguous-steps", self.blockers())

    def test_failed_job(self):
        self.check["conclusion"] = "failure"
        self.assertIn("unsuccessful", self.blockers())

    def test_stale_attempt(self):
        self.run["run_attempt"] = 2
        self.assertIn("unbound-job", self.blockers())

    def test_other_source(self):
        self.run["head_repository"] = dict(full_name="other/fork")
        self.assertIn("unbound-job", self.blockers())

    def test_wrong_revision(self):
        self.job["head_sha"] = "b"*40
        self.assertIn("wrong-head", self.blockers())

    def test_lock_install(self):
        self.assertTrue(ci.log_facts(STAMP + "##[group]Run npm ci")["locked_install"])
        self.assertFalse(ci.log_facts(STAMP + "##[group]Run npm ci || true")["locked_install"])

    def test_partial_list(self):
        with patch.object(ci, "api", return_value=dict(total_count=3,check_runs=[])):
            with self.assertRaisesRegex(ValueError,"Partial"):
                ci.collect(HEAD)

    def test_missing_checks_hold(self):
        with patch.object(ci,"api",return_value=dict(total_count=0,check_runs=[])), \
             patch.object(ci,"read",return_value='{"total_count":0,"check_runs":[]}'):
            result = ci.collect(HEAD)
            self.assertEqual(set(result["required_gaps"]), set(ci.REQUIRED))
            self.assertEqual(result["gate"],"HOLD")

    def test_portable_requires_reconciliation(self):
        for obj in (self.check, self.job, self.run):
            obj["name"] = ci.PORTABLE
        self.run["path"] = ".github/workflows/portable-recovery.yml"
        def blockers():
            return ci.inspect(HEAD, ci.PORTABLE, ci.FOLLOWUP, self.check, self.job,
                              self.run, self.facts)["blockers"]
        steps = self.job["steps"] = [
            dict(name=n, status="completed", conclusion="success") for n in ci.FOLLOWUP[1]]
        self.assertEqual(blockers(), [])
        item = next(s for s in steps if s["name"] ==
                    "Check redacted receipt handling and synthetic export reconciliation")
        item["conclusion"] = "skipped"
        self.assertIn("incomplete-steps", blockers())
        steps.remove(item)
        self.assertIn("missing-or-ambiguous-steps", blockers())

    def test_ambiguous_portable_in_summary(self):
        import json
        payload = dict(total_count=2, check_runs=[
            dict(name=ci.PORTABLE, id=i, status="completed", conclusion="success",
                 details_url=ci.ROOT+str(i)) for i in (1, 2)])
        with patch.object(ci, "read", return_value=json.dumps(payload)):
            self.assertIn(ci.PORTABLE, ci.collect(HEAD)["required_gaps"])

    def test_recheck_does_not_reuse_prior_snapshot(self):
        empty = '{"total_count":0,"check_runs":[]}'
        partial = '{"total_count":1,"check_runs":[]}'
        with patch.object(ci, "read", side_effect=[empty, empty, partial]):
            ci.collect(HEAD)
            with self.assertRaisesRegex(ValueError, "Partial"):
                ci.collect(HEAD)

    def test_partial_second_snapshot(self):
        with patch.object(ci, "read", side_effect=[
                '{"total_count":0,"check_runs":[]}', '{"total_count":1,"check_runs":[]}']):
            with self.assertRaisesRegex(ValueError, "changed"):
                ci.collect(HEAD)
