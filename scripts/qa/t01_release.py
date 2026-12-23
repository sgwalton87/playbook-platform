"""T01 release evidence. Emit fingerprints only. Never admit a run or change its registry."""
import hashlib
import json
import os
from pathlib import Path
import re
import sys

CANDIDATE = "a66c3467ca1e346f2d0b27d6be4ed0a660c98ef1"
PREVIOUS = "3ebc445c31099b0d49c293896135c7d86c2a983b"
API = "http://127.0.0.1:54321"
TARGET = dict(environment="isolated-hosted", runner="github-hosted",
              app="http://127.0.0.1:3000", api=API, mail="http://127.0.0.1:54324",
              disposable=True, app_egress="loopback-only", candidate=CANDIDATE)


def require(condition, label):
    if not condition:
        raise ValueError("T01 evidence mismatch: " + label)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def fingerprint(path):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size, "missing input")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def preflight(env):
    require(env["CANDIDATE"] == CANDIDATE and env["PREVIOUS"] == PREVIOUS, "revision")
    require(env["RUNNER_ENVIRONMENT"] == TARGET["runner"], "runner")
    require(env["GITHUB_REPOSITORY"] == "sgwalton87/playbook-platform", "repository")
    require(env["GITHUB_REF"] == "refs/heads/qa/combined-559-dec22", "QA branch")
    require(env["GITHUB_EVENT_NAME"] == "push" and env["GITHUB_RUN_ATTEMPT"] == "1", "trigger")
    require(re.fullmatch("[1-9][0-9]*", env["GITHUB_RUN_ID"]), "run")
    require(re.fullmatch("[a-f0-9]{40}", env["GITHUB_SHA"]), "harness")
    require(env.get("T01_APPROVED_TARGET_SHA256") == digest(TARGET), "independent target approval")


def collect(env, folder):
    preflight(env)
    guard_file = folder / "t01-denials.json"
    guard = json.loads(guard_file.read_bytes())
    for key, value in dict(candidate=CANDIDATE, harness=env["GITHUB_SHA"],
                           run=env["GITHUB_RUN_ID"], attempt=1).items():
        require(guard.get(key) == value, "guard " + key)
    checks = guard["target_denials"]
    require(len(checks) == guard["negative_checks"] == 9 and
            {"production_identity","missing_config","unapproved_target"} <= checks.keys(), "guards")
    seen = set()
    for check in checks.values():
        require(check["denied"] is True and type(check["writes"]) is int and check["writes"] == 0
                and check["before"] == check["after"] and re.fullmatch("[a-f0-9]{64}",check["before"])
                and re.fullmatch("[a-f0-9]{64}",check["proof"]) and check["proof"] not in seen, "denial")
        seen.add(check["proof"])
    target = (folder / "t01-target").read_text().splitlines()
    require(target == [API, API, API], "service and both application resolvers")
    require((folder / "t01-restores").read_text().splitlines() ==
            [PREVIOUS,CANDIDATE,PREVIOUS,CANDIDATE], "served rollback sequence")
    builds = {}
    for slot in ("previous", "candidate"):
        archive = folder / (slot + ".tar")
        log = folder / (slot + "-build.log")
        tree = (folder / (slot + ".hash")).read_text().strip()
        require(re.fullmatch("[a-f0-9]{64}",tree), "build fingerprint")
        artifact = fingerprint(archive)
        require(artifact == (folder / (slot + ".tar.sha256")).read_text().split()[0], "archive")
        log_hash = fingerprint(log)
        require(log_hash == (folder / (slot + ".loghash")).read_text().strip(), "build log")
        normalized = b" ".join(re.sub(rb"\x1b\[[0-9;]*m", b"", log.read_bytes()).lower().split())
        require(b"canonical playbook os public project configuration" not in normalized and
                b"playbook supabase public environment variables are missing" not in normalized, "fallback")
        builds[slot] = dict(artifact=artifact, build_sha256=tree, build_log_sha256=log_hash)
    require(builds["previous"]["build_sha256"] != builds["candidate"]["build_sha256"], "distinct builds")
    receipt = dict(sha=CANDIDATE, previous=PREVIOUS, harness=env["GITHUB_SHA"],
                   environment=TARGET["environment"], run_id=env["GITHUB_RUN_ID"], attempt=1,
                   approved_target_sha256=env["T01_APPROVED_TARGET_SHA256"],
                   resolved_target_sha256=digest(dict(TARGET,api=target[-1])),
                   using_canonical_fallback=False, guards_sha256=fingerprint(guard_file),
                   rollback=builds["previous"], **builds["candidate"])
    return dict(receipt, evidence_hash=digest(receipt))


if __name__ == "__main__":
    if sys.argv[1:] == ["target"]:
        print(digest(TARGET))
    elif sys.argv[1:] == ["preflight"]:
        preflight(os.environ)
    elif sys.argv[1:] == ["collect"]:
        root = Path(os.environ["RUNNER_TEMP"])
        record = collect(os.environ, root)
        with (root / "t01-release.json").open("x") as output:
            json.dump(record, output, sort_keys=True)
    else:
        raise SystemExit("expected target, preflight or collect")
