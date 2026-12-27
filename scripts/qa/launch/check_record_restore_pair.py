"""Read-only T03 recovery receipt companion. It never dispatches or accepts a gate.

Supply the immutable candidate SHA, its explicitly reviewed branch, the
independent authorization review ID on PR #559, then fresh and legacy run IDs.
The independently reviewed workflow contract must be the original 69-step T02
workflow plus exactly the two opt-in historical recovery steps. All evidence is
bound to the candidate, reviewed before dispatch, and still HOLD.
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone

import check_db_pair as pair

BRANCH = "qa/t04-trigger-dec26"
# Historical receipts stay bound to the checker and workflow at 6ff3d813.
REVIEWER = "PlaybookNoReply"
REVIEWER_ID = 359396399
PR_NUMBER = 559
SEED = "Seed historical T03 Record and relationship identifiers before legacy upgrade or after fresh replay"
RESTORE = "Restore historical T03 Record and relationship snapshot in separate disposable database"
INPUT_BLOCK = b"""      historical_record_restore:
        description: Verify synthetic historical Record and private relationship backup restore
        type: boolean
        default: false
"""
SEED_BLOCK = (f"      - name: {SEED}\n"
              "        if: github.event_name == 'workflow_dispatch' && inputs.historical_record_restore == true\n"
              "        run: bash scripts/qa/launch/isolated/record-relationship-hosted.sh seed\n").encode()
RESTORE_BLOCK = (f"      - name: {RESTORE}\n"
                 "        if: ${{ !cancelled() && steps.certify_fail_closed.outcome == 'success' && github.event_name == 'workflow_dispatch' && inputs.historical_record_restore == true }}\n"
                 "        run: bash scripts/qa/launch/isolated/record-relationship-hosted.sh restore\n").encode()
ANCHORS = (
    (INPUT_BLOCK, b"      legacy_activities:\n"),
    (SEED_BLOCK, b"      - name: Upgrade the disposable production-code baseline with four existing patches\n"),
    (RESTORE_BLOCK, b"      - name: Stop isolated local Supabase\n"),
)
START_OLD = b'      - name: Start isolated local Supabase\n        run: supabase start\n'
START_ISOLATED = b'      - name: Start isolated local Supabase\n        run: |\n          set -euo pipefail\n          python3 scripts/qa/launch/isolated/database-certification-ports.py\n          supabase start\n'
START_NEXT = b"      - name: Replay full migration chain from zero\n"
LATE_STAGE = b'          # Later Feed/consent migrations depend on these staged session, Record and block functions.\n          mkdir "$RUNNER_TEMP/late-upgrade"\n          mv supabase/migrations/20261223191500_feed_write_session.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261223192100_feed_public_authority.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261223201500_feed_consent_withdrawal.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261223211700_public_story_read.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261224001500_onboarding_safety_choice.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261224235000_feed_binding_visibility_boundary.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226021000_profile_selection_role_disambiguation.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226033000_explicit_invitation_decision.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226051000_active_profile_edits.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226162000_active_record_issuer.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226162500_active_record_publication.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226164000_media_kit_owner_access.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226191000_messaging_current_reader_consent.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226221500_active_role_selection.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226222500_retire_feed_authority_on_account_change.sql "$RUNNER_TEMP/late-upgrade/"\n          mv supabase/migrations/20261226235500_stabilize_feed_authority_trigger.sql "$RUNNER_TEMP/late-upgrade/"\n'
LATE_REPLAY = b'          files=("$RUNNER_TEMP"/late-upgrade/*.sql)\n          test "${#files[@]}" -eq 16\n          expected=(\n            20261223191500_feed_write_session.sql\n            20261223192100_feed_public_authority.sql\n            20261223201500_feed_consent_withdrawal.sql\n            20261223211700_public_story_read.sql\n            20261224001500_onboarding_safety_choice.sql\n            20261224235000_feed_binding_visibility_boundary.sql\n            20261226021000_profile_selection_role_disambiguation.sql\n            20261226033000_explicit_invitation_decision.sql\n            20261226051000_active_profile_edits.sql\n            20261226162000_active_record_issuer.sql\n            20261226162500_active_record_publication.sql\n            20261226164000_media_kit_owner_access.sql\n            20261226191000_messaging_current_reader_consent.sql\n            20261226221500_active_role_selection.sql\n            20261226222500_retire_feed_authority_on_account_change.sql\n            20261226235500_stabilize_feed_authority_trigger.sql\n          )\n          args=()\n          for i in "${!expected[@]}"; do\n            file="${files[$i]}"\n            test "${file##*/}" = "${expected[$i]}"\n            args+=(-f "$file")\n          done\n          psql "$LOCAL_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 "${args[@]}"\n'
MARKER = re.compile(
    r"\S+Z T03 historical Record and support restore scope passed: "
    r"candidate=([0-9a-f]{40}) pre_mutation_source=([0-9a-f]{64}) "
    r"post_mutation_source=([0-9a-f]{64}) restored_target=([0-9a-f]{64})"
)


OWNERSHIP_MARKER = re.compile(
    r"\S+Z T03 restored ownership and ACL parity: source=([0-9a-f]{64}) restored=([0-9a-f]{64})"
)


def original_workflow(source):
    """Remove only the exact, correctly positioned additions for the old contract."""
    old = source
    # This exact CI-only startup change is reviewed separately; preserve the
    # pinned T02 workflow contract by stripping only the exact anchored block.
    if old.count(START_ISOLATED) != 1 or old.count(START_ISOLATED + START_NEXT) != 1:
        raise ValueError("Unexpected or missing reviewed auxiliary-port isolation")
    old = old.replace(START_ISOLATED + START_NEXT, START_OLD + START_NEXT, 1)
    # Later source migrations require deferral on the legacy path. Only the
    # explicitly listed append blocks and their precise positions are allowed.
    stage_anchor = b'          mv supabase/migrations/20261223171000_record_summary_read.sql "$RUNNER_TEMP/record-upgrade/"\n'
    replay_anchor = b'          psql "$LOCAL_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1 "${args[@]}"\n'
    for anchor, late in ((stage_anchor, LATE_STAGE), (replay_anchor, LATE_REPLAY)):
        if old.count(late) != 1 or old.count(anchor + late) != 1:
            raise ValueError("Unexpected late migration stage or replay contract")
        old = old.replace(anchor + late, anchor, 1)
    for block, anchor in ANCHORS:
        if old.count(block) != 1 or old.count(block + anchor) != 1:
            raise ValueError("Unexpected T03 workflow placement or condition")
        old = old.replace(block + anchor, anchor, 1)
    return old


def contract(source):
    """Recognize only the reviewed T02 contract plus these exact added blocks.

    Keep the existing 458ef1f3/C74 policy untouched; any other workflow edit
    requires a new contract design and independent review, not a new digest.
    """
    base = pair.contract(original_workflow(source), pair.REVIEWED_HEAD)
    expected = {}
    for name, legacy_only in base.items():
        if name == "Upgrade the disposable production-code baseline with four existing patches":
            expected[SEED] = False
        if name == "Stop isolated local Supabase":
            expected[RESTORE] = False
        expected[name] = legacy_only
    if len(expected) != 71 or sum(expected.values()) != 4:
        raise ValueError("Unexpected T03 workflow shape")
    return expected


def digest(source):
    return hashlib.sha256(source).hexdigest()


def approval_body(head, branch, workflow_digest):
    """Exact affirmative statement for an independent review, not a self-approval."""
    return (
        "T03 historical recovery isolated dispatch authorization\n"
        f"candidate={head}\n"
        f"branch={branch}\n"
        f"workflow_sha256={workflow_digest}\n"
        "historical_record_restore=true\n"
        "legacy_activities=false,true\n"
        "I independently inspected this exact candidate and workflow and authorize one "
        "fresh and one legacy disposable hosted dispatch only. No merge, release, "
        "production or T03 acceptance is authorized."
    )


def timestamp(value):
    time = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if time.tzinfo is None:
        raise ValueError("Missing timestamp zone")
    return time.astimezone(timezone.utc)


def approval(review_id, head, branch, workflow_digest):
    """Always re-read the independently authored GitHub review by immutable ID.

    A review may be a COMMENTED review on #559: the explicit full candidate
    and workflow digest in the affirmative body govern this isolated command,
    not a merge approval for #559's different PR head.
    """
    review = pair.get(f"pulls/{PR_NUMBER}/reviews/{review_id}")
    if (review["id"] != review_id or review["user"]["login"] != REVIEWER
            or review["user"]["id"] != REVIEWER_ID
            or review["state"] not in ("COMMENTED", "APPROVED")
            or review["body"].strip() != approval_body(head, branch, workflow_digest)):
        raise ValueError("No independently reviewed exact dispatch authorization")
    timestamp(review["submitted_at"])
    return review


PORT_MARKER = re.compile(
    r"\S+Z T03 CI auxiliary ports isolated: database=54322 ephemeral=(\d+)-(\d+) auxiliary=([0-9,]+)"
)


def isolation_facts(log):
    matches = [m for line in log.splitlines() if (m := PORT_MARKER.fullmatch(line))]
    if len(matches) != 1:
        raise ValueError("Missing or ambiguous auxiliary port isolation marker")
    low, high = map(int, matches[0].groups()[:2])
    ports = list(map(int, matches[0].group(3).split(",")))
    if (not 1 <= low <= high <= 65535 or len(ports) != 6 or len(set(ports)) != 6
            or any(not 25420 <= p < 32000 or low <= p <= high for p in ports)):
        raise ValueError("Unexpected auxiliary port assignments")
    return dict(database=54322, ephemeral=[low, high], auxiliary=ports)


def restore_facts(log, head):
    matches = [m for line in log.splitlines() if (m := MARKER.fullmatch(line))]
    if len(matches) != 1:
        raise ValueError("Missing or ambiguous recovery marker")
    candidate, pre, post, restored = matches[0].groups()
    if candidate != head or pre == post or post != restored:
        raise ValueError("Unbound or inconsistent recovery digests")
    ownership = [m for line in log.splitlines() if (m := OWNERSHIP_MARKER.fullmatch(line))]
    if len(ownership) != 1 or ownership[0].group(1) != ownership[0].group(2):
        raise ValueError("Missing, ambiguous or mismatched owner/ACL parity marker")
    return dict(pre_mutation_source=pre, post_mutation_source=post, restored_target=restored,
                ownership_acl_source=ownership[0].group(1), ownership_acl_restored=ownership[0].group(2))


def collect(head, branch, review_id, fresh, legacy):
    if (not pair.ci.SHA.fullmatch(head) or branch != BRANCH or fresh == legacy
            or any(type(i) is not int or i < 1 for i in (review_id, fresh, legacy))):
        raise ValueError("Expected pinned candidate, branch, review and two distinct dispatches")
    data = pair.get(f"contents/{pair.WORKFLOW}?ref={head}")
    source = base64.b64decode("".join(data["content"].split()), validate=True)
    expected = contract(source)
    fingerprint = digest(source)
    decision = approval(review_id, head, branch, fingerprint)
    a, jid1, one = pair.receipt(head, branch, fresh, expected, False)
    b, jid2, two = pair.receipt(head, branch, legacy, expected, True)
    if (jid1 == jid2 or a["workflow_id"] != b["workflow_id"]
            or a["check_suite_id"] == b["check_suite_id"]):
        raise ValueError("Reused or mismatched workflow evidence")
    for run, jid, record, legacy_mode in ((a, jid1, one, False), (b, jid2, two, True)):
        if (run["run_attempt"] != 1 or timestamp(decision["submitted_at"]) >= timestamp(run["created_at"])):
            record["blockers"].append("dispatch-not-authorized-before-first-attempt")
        for key in ("actor", "triggering_actor"):
            if run[key]["login"] == REVIEWER or run[key]["id"] == REVIEWER_ID:
                record["blockers"].append("reviewer-dispatched-own-approval")
        # The exact contract requires historical_record_restore==true for
        # both added steps. Coverage verified each succeeded and the distinct
        # fresh/legacy condition outcomes; an input flag echoed in text alone
        # cannot earn credit. Both cleanup steps must also succeed.
        try:
            log = pair.ci.read(f"actions/jobs/{jid}/logs")
            record["digests"] = restore_facts(log, head)
            record["isolation"] = isolation_facts(log)
        except ValueError:
            record["blockers"].append("missing-or-invalid-recovery-marker-or-port-isolation")
        if not record["blockers"]:
            record["historical_record_restore"] = True
            record["legacy_activities"] = legacy_mode
    # Do not accept overlapping jobs even if both ended green. The workflow
    # has cancel-in-progress for this branch; a subsequent run must wait until
    # the first job has completed all steps including cleanup. Read job
    # timestamps from GitHub, not the operator or log echo.
    for run, jid, record in ((a, jid1, one), (b, jid2, two)):
        job = pair.get(f"actions/jobs/{jid}")
        if (job["id"] != jid or job["run_id"] != run["id"]
                or job["head_sha"] != head or job["run_attempt"] != 1
                or job["status"] != "completed" or job["conclusion"] != "success"):
            raise ValueError("Unbound completed job timestamps")
        start, end = timestamp(job["started_at"]), timestamp(job["completed_at"])
        if not timestamp(run["created_at"]) <= start < end:
            raise ValueError("Inconsistent job timestamps")
        record["completed_at"] = job["completed_at"]
    if not timestamp(a["created_at"]) < timestamp(b["created_at"]):
        two["blockers"].append("missing-or-reversed-dispatch-order")
    if not timestamp(one["completed_at"]) < timestamp(b["created_at"]):
        two["blockers"].append("fresh-cleanup-not-complete-before-legacy-dispatch")
    # Both independent paths must converge on the same effective catalog.
    # Separate seed timestamps may make row digests differ across paths.
    if ("digests" in one and "digests" in two
            and one["digests"]["ownership_acl_source"] != two["digests"]["ownership_acl_source"]):
        two["blockers"].append("fresh-legacy-catalog-parity-mismatch")
    keys = ("created_at", "id", "head_sha", "head_branch", "event", "path", "workflow_id", "check_suite_id",
            "run_attempt", "status", "conclusion", "updated_at", "actor", "triggering_actor")
    for run in (a, b):
        latest = pair.get(f'actions/runs/{run["id"]}')
        if any(latest[k] != run[k] for k in keys):
            raise ValueError("Run changed during inspection")
    if approval(review_id, head, branch, fingerprint) != decision:
        raise ValueError("Independent review changed during inspection")
    return dict(head=head, branch=branch, workflow_sha256=fingerprint,
                authorization_review=f"https://github.com/{pair.ci.REPO}/pull/{PR_NUMBER}#pullrequestreview-{review_id}",
                gate="HOLD", evidence_only=True, pair_complete=not (one["blockers"] or two["blockers"]),
                fresh=one, legacy=two)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("head")
    parser.add_argument("branch")
    parser.add_argument("review_id", type=int)
    parser.add_argument("fresh", type=int)
    parser.add_argument("legacy", type=int)
    try:
        result = collect(**vars(parser.parse_args()))
    except (KeyError, ValueError, TypeError, AttributeError, OSError, subprocess.SubprocessError) as exc:
        result = dict(gate="HOLD", evidence_only=True, pair_complete=False, error=type(exc).__name__)
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["pair_complete"] else 1)
