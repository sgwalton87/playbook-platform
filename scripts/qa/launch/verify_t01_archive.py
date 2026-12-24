"""Check one hosted QA archive against the existing T01 hold. No writes or verdicts.

Release engineering, 2026-12-23. See registry.py and scripts/qa/t01_release.py.
Run with the registry path, ZIP, and the independently retrieved GitHub run
and artifact API metadata files. Never take expected metadata from the ZIP.
"""
import hashlib
import json
import re
import sqlite3
import sys
import zipfile
from pathlib import Path

import registry

REPO = "sgwalton87/playbook-platform"
HARNESS = "c636eff248cfe65090870c2265a0cac3aab9f17f"
PARENT = "49cdde427d285c7634949a56e3b1a5ecbf334d6f5f0261b67081200b5d081384"
TARGET = "2bcedf331d7d13518a8d36ee7ee3817673b9d12c708540b23bfcabefeda2b353"
GUARDS = set("""missing_config missing_application missing_permission unapproved_target
production_identity invalid_localhost unapproved_target_database production_identity_database
invalid_localhost_database""".split())


def require(valid, reason):
    if not valid:
        raise ValueError(reason)


def basis(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("begin")
        require(not db.execute("select 1 from leases").fetchone(), "occupied")
        run, raw = db.execute("select id,identity from runs order by rowid desc limit 1").fetchone()
        identity = json.loads(raw)
        require(registry.digest(identity) == run and
                identity["approved_target_sha256"] == TARGET and
                identity["environment"] == "isolated-hosted", "changed baseline")
        state = db.execute("select status,attempt,receipt from cases where run=? and id='T01'",
                           (run,)).fetchone()
        require(state == ("BLOCKED", 1, PARENT), "recheck latest status")
        def event(key):
            raw, prev = db.execute("select payload,prev from events where hash=? and run=? and id='T01'",
                                   (key, run)).fetchone()
            return json.loads(raw), prev
        review, prev = event(PARENT)
        original, anchor = event(prev)
        require(registry.digest([run, "T01", review, prev]) == PARENT and
                registry.digest([original, anchor]) == prev and
                review["reviewer"] == "PlaybookNoReply", "review history")
        return identity
    finally:
        db.close()


def fingerprint(data):
    return hashlib.sha256(data).hexdigest()


def verify(identity, archive, job, artifact):
    run = str(job["id"])
    require(type(job["id"]) is int and job["id"] > 0 and type(job["run_attempt"]) is int and
            type(artifact["id"]) is int and artifact["id"] > 0 and
            job["head_sha"] == HARNESS and job["repository"]["full_name"] == REPO and
            job["head_repository"]["full_name"] == REPO and
            job["head_branch"] == "qa/combined-559-dec22" and job["event"] == "push" and
            job["path"] == ".github/workflows/t01-isolated.yml" and
            job["run_attempt"] == 1 and job["status"] == "completed" and
            job["conclusion"] == "success", "hosted run")
    require(artifact["expired"] is False and artifact["name"] == f"t01-evidence-{run}-1" and
            artifact["workflow_run"]["id"] == job["id"] and
            artifact["workflow_run"]["head_sha"] == HARNESS and
            0 < archive.stat().st_size == artifact["size_in_bytes"] <= 1_000_000 and
            artifact["digest"] == "sha256:" + fingerprint(archive.read_bytes()), "GitHub artifact")
    with zipfile.ZipFile(archive) as z:
        require(sorted(z.namelist()) == ["t01-denials.json", "t01-release.json"] and
                all(i.file_size <= 1_000_000 for i in z.infolist()), "unexpected archive")
        record = json.loads(z.read("t01-release.json"))
        guards = z.read("t01-denials.json")
    evidence = record.pop("evidence_hash")
    require(registry.digest(record) == evidence and
            record["guards_sha256"] == fingerprint(guards), "receipt binding")
    checks = json.loads(guards)
    registry.check_target_denials(checks)
    require(type(checks["attempt"]) is int and type(record["attempt"]) is int and
            set(checks["target_denials"]) == GUARDS and
            checks["scope"] == "pre-start synthetic guard only" and
            checks["candidate"] == identity["sha"] and checks["harness"] == HARNESS and
            checks["run"] == run and checks["attempt"] == 1, "guard scope")
    require(record["harness"] == HARNESS and record["run_id"] == run and record["attempt"] == 1 and
            record["using_canonical_fallback"] is False and
            record["approved_target_sha256"] == record["resolved_target_sha256"] == TARGET and
            all(record[k] == identity[k] for k in ("sha", "previous", "environment")), "target or revision")
    source = Path(registry.__file__).read_text()
    predicates = source[source.index("TARGET_DENIALS ="):source.index("class Registry:")].strip()
    require(record.get("registry_checks") == dict(validator_sha256=fingerprint(predicates.encode()),
            log_slots=["previous", "candidate"], denial_count=len(GUARDS)), "original log checks")
    for field in ("artifact", "build_sha256", "build_log_sha256"):
        pair = [record[field], record["rollback"][field]]
        require(all(re.fullmatch("[a-f0-9]{64}", value) for value in pair), "missing fingerprint")
        if field != "build_log_sha256":
            require(pair[0] != pair[1], "indistinguishable builds")
    binding = {k: record[k] for k in ("sha", "artifact", "build_sha256", "build_log_sha256",
                                     "environment", "approved_target_sha256", "harness", "run_id", "attempt")}
    require(registry.digest(binding) == record.get("artifact_identity_sha256"), "artifact identity")
    return dict(run=run, github_artifact=artifact["id"], evidence_hash=evidence,
                artifact_identity_sha256=registry.digest(binding), guards=len(GUARDS),
                status="HOLD for registry reconciliation and independent review")


def verify_recorded(database, archive, job, artifact):
    """Recheck a saved observation without claiming a lane or dispatching work."""
    db = sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("begin")
        require(not db.execute("select 1 from leases").fetchone(), "occupied")
        run, raw = db.execute("select id,identity from runs order by rowid desc limit 1").fetchone()
        identity = json.loads(raw)
        require(registry.digest(identity) == run, "registry identity")
        parent = identity["parent"]
        saved = db.execute("select identity from runs where id=?", (parent,)).fetchone()
        require(saved and registry.digest(json.loads(saved[0])) == parent, "prior identity")
        base = json.loads(saved[0])
        require(base["approved_target_sha256"] == TARGET and base["environment"] == "isolated-hosted",
                "prior approval")
        prior = db.execute("select receipt from cases where run=? and id='T01'", (parent,)).fetchone()
        require(prior == (PARENT,), "prior receipt")
        row = db.execute("select status,attempt,receipt,fingerprint from cases where run=? and id='T01'",
                         (run,)).fetchone()
        require(row and row[:2] in (("BLOCKED", 1), ("PASS", 1)) and
                row[3] == registry.digest([run, registry.CASES["T01"]]), "review state changed")
        raw, prev = db.execute("select payload,prev from events where run=? and id='T01' and hash=?",
                               (run, row[2])).fetchone()
        event = json.loads(raw)
        observation = row[2]
        status = "HOLD for independent review"
        if row[0] == "PASS":
            require(observation == "c8007ad4521e2f590b0b770860edba693d7f3ee2553383c255a02fbc14029032"
                    and registry.digest([run, "T01", event, prev]) == observation
                    and event["reviewer"] == "PlaybookNoReply"
                    and event["review_link"] == "https://github.com/sgwalton87/playbook-platform/pull/559#pullrequestreview-6488265260"
                    and event["status"] == "PASS" and event["scope"] == "isolated engineering only",
                    "unrecognized verdict")
            observation = prev
            raw, prev = db.execute("select payload,prev from events where run=? and id='T01' and hash=?",
                                   (run, observation)).fetchone()
            original = json.loads(raw)
            require(original["observed"] == event["observed"] and
                    original["attempt_id"] == event["attempt_id"], "reviewed evidence changed")
            event = original
            status = "PASS for isolated engineering only"
        require(registry.digest([event, prev]) == observation and
                event["blocker_id"] == "T01-INDEPENDENT-REVIEW-" + str(job["id"]), "stored evidence")
        checked = verify(base, archive, job, artifact)
        with zipfile.ZipFile(archive) as z:
            record = json.loads(z.read("t01-release.json"))
        proof = event["observed"]
        expected = dict(base, parent=parent, harness=HARNESS, approval=proof["approval"],
                        artifact=record["artifact"], build_log_sha256=record["build_log_sha256"])
        require(identity == expected and proof["receipt"] == record and
                proof["approval"] == "https://github.com/" + REPO + "/pull/559#issuecomment-8011028451" and
                proof["artifact_id"] == artifact["id"] and proof["cleanup"] is True and
                "sha256:" + proof["zip_sha256"] == artifact["digest"], "saved archive mismatch")
        return dict(checked, registry=run, observation=observation, head=row[2], status=status)
    finally:
        db.close()


if __name__ == "__main__":
    recorded = sys.argv[1:2] == ["--recorded"]
    database, archive, job, artifact = map(Path, sys.argv[2 if recorded else 1:])
    args = (archive, json.loads(job.read_text()), json.loads(artifact.read_text()))
    result = verify_recorded(database, *args) if recorded else verify(basis(database), *args)
    print(json.dumps(result, sort_keys=True))
