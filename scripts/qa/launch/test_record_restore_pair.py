"""Synthetic T03 receipt regressions; no GitHub, database, registry or dispatch."""
import base64
from pathlib import Path
import unittest
from unittest.mock import patch

import check_record_restore_pair as t
from test_ci import LOG, SIGNAL, STAMP
import test_db_pair as oldtests
from test_ci import HEAD

PRE, POST = "1" * 64, "2" * 64
REVIEW = 112233
OWNERSHIP = "4"*64
PORTS = STAMP + "T03 CI auxiliary ports isolated: database=54322 ephemeral=32768-60999 auxiliary=25420,25421,25422,25423,25424,25425"


def marker(head=HEAD, pre=PRE, post=POST, restored=POST):
    return (STAMP + "T03 historical Record and support restore scope passed: "
            f"candidate={head} pre_mutation_source={pre} post_mutation_source={post} restored_target={restored}")


def owner_marker(source=OWNERSHIP, restored=OWNERSHIP):
    return STAMP + f"T03 restored ownership and ACL parity: source={source} restored={restored}"


class RestoreTests(unittest.TestCase):
    def setUp(self):
        self.source = (Path(__file__).resolve().parents[3] / t.pair.WORKFLOW).read_bytes()
        self.expected = t.contract(self.source)
        fixture = oldtests.PairTests()
        fixture.setUp()
        self.data, self.logs = fixture.data, fixture.logs
        self.data[f"contents/{t.pair.WORKFLOW}?ref={HEAD}"]["content"] = base64.b64encode(self.source).decode()
        self.review = dict(id=REVIEW, user=dict(login=t.REVIEWER, id=t.REVIEWER_ID),
                           state="COMMENTED", submitted_at="2026-12-24T00:00:00Z",
                           body=t.approval_body(HEAD, t.BRANCH, t.digest(self.source)))
        self.data[f"pulls/{t.PR_NUMBER}/reviews/{REVIEW}"] = self.review
        for n, job in ((1, fixture.fresh), (2, fixture.legacy)):
            run = self.data[f"actions/runs/{n}"]
            run.update(head_branch=t.BRANCH, actor=dict(login="operator", id=321),
                       triggering_actor=dict(login="operator", id=321))
            job["steps"] = [dict(name=name, status="completed",
                                 conclusion="skipped" if legacy_only and n == 1 else "success")
                            for name, legacy_only in self.expected.items()]
            job.update(started_at=f"2026-12-24T0{n}:00:01Z",
                       completed_at=f"2026-12-24T0{n}:05:00Z")
            self.data[f"actions/jobs/{n+10}"] = job
            self.logs[f"actions/jobs/{n+10}/logs"] = LOG + SIGNAL + "\n" + owner_marker() + "\n" + marker() + "\n" + PORTS
        self.fresh, self.legacy = fixture.fresh, fixture.legacy

    def inspect(self, fresh=1, legacy=2):
        with patch.object(t.pair, "get", side_effect=self.data.__getitem__), \
             patch.object(t.pair.ci, "read", side_effect=self.logs.__getitem__):
            return t.collect(HEAD, t.BRANCH, REVIEW, fresh, legacy)

    def step(self, job, name):
        return next(s for s in job["steps"] if s["name"] == name)

    def test_complete_still_hold(self):
        result = self.inspect()
        self.assertTrue(result["pair_complete"])
        self.assertEqual(result["gate"], "HOLD")
        self.assertTrue(result["evidence_only"])
        self.assertFalse(result["fresh"]["legacy_activities"])
        self.assertTrue(result["legacy"]["legacy_activities"])
        self.assertTrue(result["fresh"]["historical_record_restore"])
        self.assertEqual(result["fresh"]["digests"]["pre_mutation_source"], PRE)
        self.assertEqual(result["fresh"]["digests"]["ownership_acl_source"], OWNERSHIP)
        self.assertEqual(result["fresh"]["digests"]["ownership_acl_restored"], OWNERSHIP)
        self.assertEqual(result["fresh"]["isolation"]["auxiliary"], list(range(25420,25426)))

    def test_old_pin_unchanged(self):
        old = t.original_workflow(self.source)
        self.assertEqual(t.digest(old), t.pair.REVIEWED_WORKFLOW)
        self.assertEqual(len(t.pair.contract(old, t.pair.REVIEWED_HEAD)), 69)
        with self.assertRaises(ValueError):
            t.pair.contract(self.source, t.pair.REVIEWED_HEAD)

    def test_missing_isolation_startup_fails(self):
        with self.assertRaises(ValueError):
            t.contract(self.source.replace(t.START_ISOLATED, t.START_OLD))

    def test_changed_isolation_startup_command_fails(self):
        with self.assertRaises(ValueError):
            t.contract(self.source.replace(b"python3 scripts/qa/launch/isolated/database-certification-ports.py", b"true"))

    def test_isolation_log_missing_fails(self):
        self.logs["actions/jobs/11/logs"] = self.logs["actions/jobs/11/logs"].replace(PORTS, "")
        self.assertFalse(self.inspect()["pair_complete"])

    def test_duplicate_port_fails(self):
        with self.assertRaises(ValueError):
            t.isolation_facts(PORTS.replace("25425", "25424"))

    def test_ephemeral_port_fails(self):
        with self.assertRaises(ValueError):
            t.isolation_facts(PORTS.replace("32768-60999", "25425-60999"))

    def test_port_marker_must_not_be_script_echo(self):
        with self.assertRaises(ValueError):
            t.isolation_facts(STAMP + "echo " + PORTS.split("Z ", 1)[1])

    def test_changed_condition_fails(self):
        with self.assertRaises(ValueError):
            t.contract(self.source.replace(b"historical_record_restore == true", b"historical_record_restore == false"))

    def test_changed_original_step_fails(self):
        with self.assertRaises(ValueError):
            t.contract(self.source.replace(b"ON_ERROR_STOP=1", b"ON_ERROR_STOP=0"))

    def test_missing_late_feed_stage_fails(self):
        changed = self.source.replace(b'          mv supabase/migrations/20261223191500_feed_write_session.sql "$RUNNER_TEMP/late-upgrade/"\n', b'')
        with self.assertRaises(ValueError):
            t.contract(changed)

    def test_late_replay_order_or_count_drift_fails(self):
        changed = self.source.replace(b'test "${#files[@]}" -eq 15', b'test "${#files[@]}" -eq 5')
        with self.assertRaises(ValueError):
            t.contract(changed)

    def test_integrated_migrations_are_required_in_both_blocks_in_order(self):
        folder = Path(__file__).resolve().parents[3] / "supabase/migrations"
        # Catch later dates too. No new migration may bypass explicit review
        # by accidentally running before the historical upgrade.
        late = sorted(p.name.encode() for p in folder.glob("*.sql")
                      if p.name.split("_", 1)[0] >= "20261223191500")
        self.assertEqual(len(late), 15)
        for block in (t.LATE_STAGE, t.LATE_REPLAY):
            self.assertEqual(sorted(late, key=block.index), late)
            for name in late:
                self.assertEqual(block.count(name), 1)
                with self.assertRaises(ValueError):
                    t.contract(self.source.replace(block, block.replace(name, b"unexpected.sql")))
            for first, second in zip(late, late[1:]):
                swapped = block.replace(first, b"__swap__").replace(second, first).replace(b"__swap__", second)
                with self.assertRaises(ValueError):
                    t.contract(self.source.replace(block, swapped))

    def test_no_late_replay_fails(self):
        with self.assertRaises(ValueError):
            t.contract(self.source.replace(t.LATE_REPLAY, b''))

    def test_wrong_reviewer_fails(self):
        self.review["user"]["id"] = 123
        with self.assertRaises(ValueError):
            self.inspect()

    def test_unreviewed_head_fails(self):
        self.review["body"] = self.review["body"].replace(HEAD, "b"*40)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_unreviewed_digest_fails(self):
        self.review["body"] = self.review["body"].replace(t.digest(self.source),"a"*64)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_review_mentions_head_without_authorization_fails(self):
        self.review["body"] = f"Not authorized: {HEAD} {t.digest(self.source)}"
        with self.assertRaises(ValueError):
            self.inspect()

    def test_dismissed_review_fails(self):
        self.review["state"] = "DISMISSED"
        with self.assertRaises(ValueError):
            self.inspect()

    def test_review_after_dispatch_fails(self):
        self.review["submitted_at"] = "2026-12-24T01:30:00Z"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_reviewer_dispatched_fails(self):
        self.data["actions/runs/1"]["triggering_actor"] = self.review["user"]
        self.assertFalse(self.inspect()["pair_complete"])

    def test_skipped_seed_fails(self):
        self.step(self.fresh, t.SEED)["conclusion"] = "skipped"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_skipped_restore_fails(self):
        self.step(self.legacy, t.RESTORE)["conclusion"] = "skipped"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_cleanup_failure_fails(self):
        self.step(self.legacy, "Stop isolated local Supabase")["conclusion"] = "failure"
        self.assertFalse(self.inspect()["pair_complete"])

    def test_swapped_runs_fail(self):
        self.assertFalse(self.inspect(2,1)["pair_complete"])

    def test_missing_hash_marker_fails(self):
        self.logs["actions/jobs/12/logs"] = LOG + SIGNAL
        self.assertFalse(self.inspect()["pair_complete"])

    def test_duplicate_hash_marker_fails(self):
        self.logs["actions/jobs/11/logs"] += "\n" + marker()
        self.assertFalse(self.inspect()["pair_complete"])

    def test_digest_unchanged_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + owner_marker() + "\n" + marker(pre=POST)
        self.assertFalse(self.inspect()["pair_complete"])

    def test_restore_target_changed_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + owner_marker() + "\n" + marker(restored="3"*64)
        self.assertFalse(self.inspect()["pair_complete"])

    def test_wrong_marker_head_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + owner_marker() + "\n" + marker(head="b"*40)
        self.assertFalse(self.inspect()["pair_complete"])

    def test_script_echo_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + owner_marker() + "\n" + STAMP + "echo " + marker()
        self.assertFalse(self.inspect()["pair_complete"])

    def test_missing_ownership_marker_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + marker()
        self.assertFalse(self.inspect()["pair_complete"])

    def test_mismatched_ownership_fails(self):
        self.logs["actions/jobs/11/logs"] = LOG + SIGNAL + "\n" + owner_marker(restored="5"*64) + "\n" + marker()
        self.assertFalse(self.inspect()["pair_complete"])

    def test_duplicate_ownership_fails(self):
        self.logs["actions/jobs/11/logs"] += "\n" + owner_marker()
        self.assertFalse(self.inspect()["pair_complete"])

    def test_cross_path_catalog_mismatch_fails(self):
        self.logs["actions/jobs/12/logs"] = LOG + SIGNAL + "\n" + owner_marker(source="5"*64,restored="5"*64) + "\n" + marker()
        result = self.inspect()
        self.assertFalse(result["pair_complete"])
        self.assertIn("fresh-legacy-catalog-parity-mismatch", result["legacy"]["blockers"])

    def test_overlapping_runs_fail(self):
        self.fresh["completed_at"] = "2026-12-24T02:00:01Z"
        result = self.inspect()
        self.assertFalse(result["pair_complete"])
        self.assertIn("fresh-cleanup-not-complete-before-legacy-dispatch", result["legacy"]["blockers"])

    def test_unbound_job_timestamps_fail(self):
        self.data["actions/jobs/11"] = dict(self.fresh, run_id=2)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_wrong_branch_fails(self):
        self.data["actions/runs/2"]["head_branch"] = "main"
        with self.assertRaises(ValueError):
            self.inspect()

    def test_review_rechecked(self):
        key=f"pulls/{t.PR_NUMBER}/reviews/{REVIEW}"
        decisions=iter([self.review,dict(self.review,state="DISMISSED")])
        with patch.object(t.pair,"get",side_effect=lambda p:next(decisions) if p == key else self.data[p]), \
             patch.object(t.pair.ci,"read",side_effect=self.logs.__getitem__):
            with self.assertRaises(ValueError):
                t.collect(HEAD,t.BRANCH,REVIEW,1,2)


if __name__ == "__main__":
    unittest.main()
