"""T02 read-only receipt inspector. Never dispatch, write the registry or approve a gate."""
import json
import re
import subprocess
import sys
from functools import lru_cache

REPO = "sgwalton87/playbook-platform"
ROOT = "https://github.com/" + REPO + "/actions/runs/"
SHA = re.compile("[0-9a-f]{40}")
CANARY = "Prove failed database assertions stop certification"
DB = "certify-local-database"
PORTABLE = "two-learners"
REQUIRED = {
    "validate": ("ci", ["Install dependencies", "Lint", "PBOS Audit Control", "Test", "Build"]),
    "Dependency security audit": ("ci", ["Run npm ci", "Dependency security audit"]),
    DB: ("database-certification", ["Replay full migration chain from zero", CANARY,
                                   "Stop isolated local Supabase"]),
    "Trusted localhost Scholar QA": ("ci", ["Run exact-SHA Scholar journey and tear down"]),
    "Public browser QA": ("platform-qa", ["Build application", "Run desktop tablet mobile accessibility QA"]),
}
FOLLOWUP = ("portable-recovery", [
    "Prepare runner", "Check redacted receipt handling and synthetic export reconciliation",
    "Replay migrations on disposable Supabase", "Two Auth sessions and live record exports",
    "Test isolated storage disposition and incomplete receipts", "Desktop and phone idle-session lock",
    "Self-hosted Auth provider and rollback", "Private record regression tests", "Destroy isolated instance",
])


def read(path):
    # Only return selected fields from logs. No raw job logs on disk or in reports.
    return subprocess.check_output(["gh", "api", "repos/" + REPO + "/" + path],
                                   timeout=45, stderr=subprocess.DEVNULL).decode(errors="replace")


@lru_cache(maxsize=None)
def api(path):
    return json.loads(read(path))


def log_facts(log):
    lines = log.splitlines()
    revisions = []
    for i, line in enumerate(lines[:-1]):
        if re.fullmatch(r"\S+Z \[command\](?:/[\w./-]+/)?git log -1 --format=%H", line):
            value = lines[i+1].split()
            if len(value) == 2 and SHA.fullmatch(value[1]):
                revisions.append(value[1])
    return {
        "checkout": revisions[0] if len(revisions) == 1 else None,
        "locked_install": any(re.fullmatch(r"\S+Z ##\[group\]Run npm ci", s) for s in lines),
        "diagnostic": any(re.fullmatch(
            r"\S+Z psql:supabase/tests/certification_failure_canary.sql:\d+: ERROR:\s+CERTIFICATION_FAILURE_CANARY",
            s) for s in lines),
    }


def inspect(head, name, spec, check, job, run, facts):
    workflow, required = spec
    reasons = []
    link = ROOT + str(run["id"]) + "/job/" + str(job["id"])
    if (check["details_url"] != link or job["html_url"] != link or job["run_id"] != run["id"]
            or job["name"] != name or check["name"] != name or check["app"]["slug"] != "github-actions"
            or run["path"] != ".github/workflows/" + workflow + ".yml"
            or run["repository"]["full_name"] != REPO or run["head_repository"]["full_name"] != REPO
            or run["run_attempt"] != job["run_attempt"]):
        reasons.append("unbound-job")
    if any(obj["head_sha"] != head for obj in (check, job, run)):
        reasons.append("wrong-head")
    if any(obj["status"] != "completed" or obj["conclusion"] != "success" for obj in (check, job, run)):
        reasons.append("unsuccessful")
    steps = job["steps"]
    names = [s["name"] for s in steps]
    missing = [s for s in required if names.count(s) != 1]
    if missing:
        reasons.append("missing-or-ambiguous-steps")
    incomplete = [s["name"] for s in steps if s["status"] != "completed" or s["conclusion"] != "success"]
    if incomplete:
        reasons.append("incomplete-steps")
    if facts["checkout"] != head:
        reasons.append("different-checkout" if facts["checkout"] else "checkout-unproven")
    if name == DB and not facts["diagnostic"]:
        reasons.append("missing-failure-diagnostic")
    if name in ("validate", "Dependency security audit") and not facts["locked_install"]:
        reasons.append("locked-install-unproven")
    return dict(name=name, url=link, result=job["conclusion"], attempt=job["run_attempt"],
                checkout=facts["checkout"], blockers=reasons, missing=missing, incomplete=incomplete,
                canary_observed=facts["diagnostic"] if name == DB else None)


def collect(head):
    if not SHA.fullmatch(head):
        raise ValueError("Full commit required")
    path = "commits/" + head + "/check-runs?per_page=100"
    api.cache_clear()
    payload = api(path)
    checks = payload["check_runs"]
    if len(checks) != payload["total_count"]:
        raise ValueError("Partial check list")
    report = {}
    specs = dict(REQUIRED)
    if any(c["name"] == PORTABLE for c in checks):
        specs[PORTABLE] = FOLLOWUP
    for name, spec in specs.items():
        matches = [c for c in checks if c["name"] == name]
        if len(matches) != 1:
            report[name] = {"blockers": ["ambiguous" if matches else "missing"]}
            continue
        check = matches[0]
        link = check["details_url"]
        m = re.fullmatch(re.escape(ROOT) + r"(\d+)/job/(\d+)", link)
        if not m:
            raise ValueError("Unbound job link")
        run = api("actions/runs/" + m[1])
        job = api("actions/jobs/" + m[2])
        facts = log_facts(read("actions/jobs/" + m[2] + "/logs") if job["conclusion"] == "success" else "")
        row = inspect(head, name, spec, check, job, run, facts)
        if facts["checkout"] and facts["checkout"] != head:
            row["same_tree"] = (api("git/commits/" + head)["tree"]["sha"] ==
                                api("git/commits/" + facts["checkout"])["tree"]["sha"])
        report[name] = row
    def revision(data):
        return sorted((c["id"], c["status"], c["conclusion"], c["details_url"]) for c in data["check_runs"])
    latest = json.loads(read(path))
    if latest["total_count"] != len(latest["check_runs"]) or revision(payload) != revision(latest):
        raise ValueError("Check set changed during inspection")
    return dict(case="T02", head=head, gate="HOLD", evidence_only=True, jobs=report,
                required_gaps=[name for name in specs if report[name]["blockers"]])


if __name__ == "__main__":
    print(json.dumps(collect(sys.argv[1]), indent=2))
