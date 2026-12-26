"""Synthetic offline receipts. No GitHub dispatch, database or registry."""
import unittest
from pathlib import Path
import hashlib
import base64
from unittest.mock import patch

import check_db_pair as pair
import test_ci
from test_ci import HEAD, LOG, SIGNAL


class PairTests(unittest.TestCase):
    def setUp(self):
        self.expected = dict.fromkeys(pair.ci.REQUIRED[pair.ci.DB][1], False)
        self.expected.update(stage=True, upgrade=True, amounts=True, replay=True, privacy=False)
        self.data = {f"contents/{pair.WORKFLOW}?ref={HEAD}": dict(content="")}
        self.logs = {}
        for number in (1, 2):
            record = test_ci.ReceiptTests()
            record.setUp()
            job_id = number + 10
            link = pair.ci.ROOT + f"{number}/job/{job_id}"
            record.run.update(id=number, event="workflow_dispatch", head_branch="qa",
                              check_suite_id=number, workflow_id=4, updated_at="fixed",
                              created_at=f"2026-12-24T0{number}:00:00Z")
            record.check.update(id=number, check_suite=dict(id=number), details_url=link)
            record.job.update(id=job_id, run_id=number, html_url=link,
                              check_run_url=f"https://api.github.com/repos/{pair.ci.REPO}/check-runs/{number}",
                              steps=[dict(name=n, status="completed",
                                          conclusion="skipped" if flag and number == 1 else "success")
                                     for n, flag in self.expected.items()])
            self.data[f"actions/runs/{number}"] = record.run
            self.data[f"actions/runs/{number}/attempts/1/jobs"] = dict(total_count=1, jobs=[record.job])
            self.data[f"check-runs/{number}"] = record.check
            self.logs[f"actions/jobs/{job_id}/logs"] = LOG + SIGNAL
        self.fresh = self.data["actions/runs/1/attempts/1/jobs"]["jobs"][0]
        self.legacy = self.data["actions/runs/2/attempts/1/jobs"]["jobs"][0]

    def inspect(self, first=1, second=2):
        with patch.object(pair, "contract", return_value=self.expected), \
             patch.object(pair, "get", side_effect=self.data.__getitem__), \
             patch.object(pair.ci, "read", side_effect=self.logs.__getitem__):
            return pair.collect(HEAD, "qa", first, second)

    def test_complete_still_holds(self):
        result = self.inspect()
        self.assertTrue(result["pair_complete"])
        self.assertEqual(result["gate"], "HOLD")
        self.assertTrue(result["evidence_only"])

    def test_swapped(self):
        self.assertFalse(self.inspect(2, 1)["pair_complete"])

    def test_one_run(self):
        with self.assertRaises(ValueError):
            self.inspect(1, 1)

    def test_wrong_checkout(self):
        self.logs["actions/jobs/12/logs"] = LOG.replace(HEAD, "b"*40) + SIGNAL
        self.assertIn("different-checkout", self.inspect()["legacy"]["blockers"])

    def test_missing_diagnostic(self):
        self.logs["actions/jobs/11/logs"] = LOG
        self.assertFalse(self.inspect()["pair_complete"])

    def test_legacy_skipped(self):
        self.legacy["steps"][3]["conclusion"] = "skipped"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_fresh_missing_conditional(self):
        self.fresh["steps"].pop(3)
        self.assertFalse(self.inspect()["pair_complete"])

    def test_cancelled(self):
        self.fresh["steps"][3]["conclusion"] = "cancelled"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_missing_privacy(self):
        self.legacy["steps"].pop()
        self.assertEqual(self.inspect()["legacy"]["missing"], ["privacy"])

    def test_duplicate(self):
        self.fresh["steps"].append(self.fresh["steps"][-1])
        self.assertFalse(self.inspect()["pair_complete"])

    def test_wrong_attempt(self):
        self.legacy["run_attempt"] = 2
        self.assertFalse(self.inspect()["pair_complete"])

    def test_wrong_branch(self):
        self.data["actions/runs/2"]["head_branch"] = "other"
        with self.assertRaises(ValueError):
            self.inspect()

    def test_wrong_check_suite(self):
        self.data["check-runs/1"]["check_suite"]["id"] = 3
        with self.assertRaises(ValueError):
            self.inspect()

    def test_ambiguous_attempt(self):
        self.data["actions/runs/2/attempts/1/jobs"]["total_count"] = 2
        with self.assertRaises(ValueError):
            self.inspect()

    def test_reviewed_candidate_contract(self):
        source = (Path(__file__).resolve().parents[3] / pair.WORKFLOW).read_bytes()
        candidate = "458ef1f357715bbda46d11549e49888b54ac6ce1"
        if hashlib.sha256(source).hexdigest() != pair.REVIEWED_WORKFLOW:
            # The successor's opt-in T03 steps must not change the legacy pin.
            import check_record_restore_pair as restore
            with self.assertRaises(ValueError):
                pair.contract(source, candidate)
            source = restore.original_workflow(source)
        steps = pair.contract(source, candidate)
        self.assertEqual((len(steps), sum(steps.values())), (69, 4))
        self.assertFalse(steps[pair.ci.CANARY])
        with self.assertRaises(ValueError):
            pair.contract(source, HEAD)
        with self.assertRaises(ValueError):
            pair.contract(source.replace(b"ON_ERROR_STOP=1", b"ON_ERROR_STOP=0"), candidate)

    def test_fingerprint_reflects_fetched_bytes(self):
        source = b"synthetic workflow"
        self.data[f"contents/{pair.WORKFLOW}?ref={HEAD}"]["content"] = base64.b64encode(source)
        self.assertEqual(self.inspect()["workflow_sha256"], hashlib.sha256(source).hexdigest())

    def test_legacy_must_follow_fresh(self):
        self.data["actions/runs/1"]["created_at"] = "2026-12-24T01:00:00Z"
        self.data["actions/runs/2"]["created_at"] = "2026-12-24T00:00:00Z"
        result = self.inspect()
        self.assertFalse(result["pair_complete"])
        self.assertIn("missing-or-reversed-dispatch-order", result["legacy"]["blockers"])

    def test_workflow_drift(self):
        with self.assertRaises(ValueError):
            pair.contract(b"workflow changed")

    def test_partial_pull_request(self):
        self.data["actions/runs/1"]["event"] = "pull_request"
        with self.assertRaises(ValueError):
            self.inspect()

    def test_stale_read(self):
        original = self.data["actions/runs/1"]
        reads = iter([original, dict(original, run_attempt=2)])

        class Changing(dict):
            def __getitem__(self, key):
                return next(reads) if key == "actions/runs/1" else super().__getitem__(key)

        self.data = Changing(self.data)
        with self.assertRaisesRegex(ValueError, "changed"):
            self.inspect()
