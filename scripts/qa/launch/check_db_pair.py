"""Read two explicit database dispatches. Never dispatch a job or change a gate.

Run with HEAD BRANCH FRESH_RUN_ID LEGACY_RUN_ID. Only read from GitHub.
Exit 0 indicates a complete pair of receipts, never release authorization.
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess

import check_ci as ci

WORKFLOW = ".github/workflows/database-certification.yml"
# Reviewed at c74f2604. A workflow edit requires a new contract review.
DIGEST = "d72061652e812f42d8e0a326ab64c976c1886ccd2f9c62dd77fed3169690a2b4"
# The Dec 24 review compared the four legacy conditions, eight ordered
# Record migrations and the new session access preflight with c74f2604.
REVIEWED_HEAD = "458ef1f357715bbda46d11549e49888b54ac6ce1"
REVIEWED_WORKFLOW = "06b23a6c719505ec98954615ffe92b9cd96a6fe54ed8fd7beec117ccbb70773f"
CONDITION = "        if: github.event_name == 'workflow_dispatch' && inputs.legacy_activities == true"
META = {"Set up job", "Post Set up Supabase CLI", "Post Check out repository", "Complete job"}


def contract(source, head=None):
    expected = REVIEWED_WORKFLOW if head == REVIEWED_HEAD else DIGEST
    if hashlib.sha256(source).hexdigest() != expected:
        raise ValueError("Review workflow change")
    lines = source.decode().splitlines()
    steps = {line[14:]: lines[i+1] == CONDITION for i, line in enumerate(lines)
             if line.startswith("      - name: ")}
    if len(steps) != 69 or sum(steps.values()) != 4 or ci.CANARY not in steps:
        raise ValueError("Unexpected workflow shape")
    return steps


def coverage(expected, steps, legacy):
    names = [s["name"] for s in steps]
    missing = [name for name in expected if name not in names]
    issues = []
    if len(set(names)) != len(names) or [n for n in names if n not in META] != list(expected):
        issues.append("step-list-mismatch")
    for step in steps:
        skip = expected.get(step["name"], False) and not legacy
        if step["status"] != "completed" or step["conclusion"] != ("skipped" if skip else "success"):
            issues.append("unexpected-step-outcome")
            break
    return dict(blockers=issues, missing=missing)


def get(path):
    # The second read of each run must not use cached API responses.
    return json.loads(ci.read(path))


def receipt(head, branch, run_id, expected, legacy):
    path = f"actions/runs/{run_id}"
    run = get(path)
    if (run["id"] != run_id or run["head_sha"] != head or run["head_branch"] != branch
            or run["event"] != "workflow_dispatch" or run["path"] != WORKFLOW
            or run["repository"]["full_name"] != ci.REPO or run["head_repository"]["full_name"] != ci.REPO
            or run["status"] != "completed" or run["conclusion"] != "success"):
        raise ValueError("Unbound run")
    attempt = run["run_attempt"]
    if type(attempt) is not int or attempt < 1:
        raise ValueError("Missing attempt")
    payload = get(f"{path}/attempts/{attempt}/jobs")
    if payload["total_count"] != 1 or len(payload["jobs"]) != 1:
        raise ValueError("Incomplete or ambiguous database jobs")
    job = payload["jobs"][0]
    job_id = job["id"]
    if type(job_id) is not int or job_id < 1:
        raise ValueError("Invalid job")
    prefix = f"https://api.github.com/repos/{ci.REPO}/check-runs/"
    match = re.fullmatch(re.escape(prefix) + r"([1-9][0-9]*)", job["check_run_url"])
    if not match:
        raise ValueError("Unbound check URL")
    check_id = int(match[1])
    check = get(f"check-runs/{check_id}")
    if check["id"] != check_id or check["check_suite"]["id"] != run["check_suite_id"]:
        raise ValueError("Unbound check")
    result = coverage(expected, job["steps"], legacy)
    # Validate all skipped steps above. Only the four legacy-only steps may
    # be absent from the fresh path's mandatory-success subset.
    active = [s for s in job["steps"] if legacy or not expected.get(s["name"], False)]
    facts = ci.log_facts(ci.read(f"actions/jobs/{job_id}/logs"))
    row = ci.inspect(head, ci.DB, ci.REQUIRED[ci.DB], check, dict(job, steps=active), run, facts)
    result["blockers"].extend(row["blockers"])
    result.update(url=ci.ROOT + f"{run_id}/job/{job_id}", attempt=attempt,
                  canary=row["canary_observed"], checkout_matches=row["checkout"] == head)
    return run, job_id, result


def collect(head, branch, fresh, legacy):
    if (not ci.SHA.fullmatch(head) or not branch or fresh == legacy
            or any(type(i) is not int or i < 1 for i in (fresh, legacy))):
        raise ValueError("Expected a pinned revision and two distinct dispatches")
    data = get(f"contents/{WORKFLOW}?ref={head}")
    source = base64.b64decode(data["content"])
    expected = contract(source, head)
    a, first_id, one = receipt(head, branch, fresh, expected, False)
    b, second_id, two = receipt(head, branch, legacy, expected, True)
    if (first_id == second_id or a["workflow_id"] != b["workflow_id"]
            or a["check_suite_id"] == b["check_suite_id"]):
        raise ValueError("Reused or mismatched workflow evidence")
    if not (a.get("created_at") and b.get("created_at") and a["created_at"] < b["created_at"]):
        two["blockers"].append("missing-or-reversed-dispatch-order")
    keys = ("created_at", "id", "head_sha", "head_branch", "event", "path", "workflow_id", "check_suite_id",
            "run_attempt", "status", "conclusion", "updated_at")
    for run in (a, b):
        latest = get(f'actions/runs/{run["id"]}')
        if any(latest[k] != run[k] for k in keys):
            raise ValueError("Run changed during inspection")
    return dict(head=head, workflow_sha256=hashlib.sha256(source).hexdigest(), gate="HOLD", evidence_only=True,
                pair_complete=not (one["blockers"] or two["blockers"]), fresh=one, legacy=two)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("head")
    parser.add_argument("branch")
    parser.add_argument("fresh", type=int)
    parser.add_argument("legacy", type=int)
    try:
        report = collect(**vars(parser.parse_args()))
    except (KeyError, ValueError, TypeError, AttributeError, OSError, subprocess.SubprocessError) as exc:
        report = dict(gate="HOLD", evidence_only=True, pair_complete=False, error=type(exc).__name__)
    print(json.dumps(report, indent=2))
    raise SystemExit(0 if report["pair_complete"] else 1)
