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


# Exact offline predicates from scripts/qa/launch/registry.py blob
# 21c6971a32bc290b02a71dfeb8c41479dda1bedb. Update only with its parity test.
VALIDATOR_SHA256 = "b251ce0cd414b78e69c5525cd917816b997554da92957cd61da635b7cee749f1"
TARGET_DENIALS = ('unapproved_target', 'missing_config', 'production_identity')


def check_target_denials(receipt):
    """Index redacted dry-run evidence only. No target is contacted."""
    count = receipt.get('negative_checks')
    checks = receipt.get('target_denials')
    if (type(count) is not int or not isinstance(checks, dict) or count != len(checks)
            or not set(TARGET_DENIALS).issubset(checks)):
        raise ValueError('missing target denial evidence')
    seen = set()
    for check in checks.values():
        if not isinstance(check, dict) or set(check) != {'denied', 'writes', 'before', 'after', 'proof'}:
            raise ValueError('invalid target denial evidence')
        if (check['denied'] is not True or type(check['writes']) is not int or check['writes'] != 0
                or check['before'] != check['after']
                or any(not isinstance(v, str) or not re.fullmatch('[0-9a-f]{64}', v)
                       for v in (check['before'], check['proof']))
                or check['proof'] in seen):
            raise ValueError('unverified target denial')
        seen.add(check['proof'])


def check_build_isolation(identity, receipt, scope):
    """T01 review only. Never retain raw logs, provider URLs or public keys."""
    log = scope.get('build_log')
    if not isinstance(log, bytes) or not log.strip():
        raise ValueError('missing build log')
    expected = identity.get('build_log_sha256')
    if hashlib.sha256(log).hexdigest() != expected or receipt.get('build_log_sha256') != expected:
        raise ValueError('unbound build log')
    # A completed Next build can still embed the default public project.
    normalized = b' '.join(re.sub(rb'\x1b\[[0-9;]*m', b'', log).lower().split())
    if (b'using the canonical playbook os public project configuration' in normalized or
            b'playbook supabase public environment variables are missing' in normalized or
            receipt.get('using_canonical_fallback') is not False):
        raise ValueError('public configuration fallback or missing attestation')
    # Compare the independently approved target fingerprint with the observed
    # browser configuration. A clean log alone cannot establish isolation.
    target = identity.get('approved_target_sha256')
    if (not isinstance(target, str) or not re.fullmatch('[a-f0-9]{64}', target) or
            receipt.get('resolved_target_sha256') != target or
            scope.get('approved_target_sha256') != target):
        raise ValueError('unbound isolated target')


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
    # Validate before runner cleanup of temporary files. Keep raw bytes in memory.
    check_target_denials(guard)
    for slot, revision in (("candidate", CANDIDATE), ("previous", PREVIOUS)):
        expected = dict(sha=revision, environment=TARGET["environment"],
                        artifact=(folder / (slot+".tar.sha256")).read_text().split()[0],
                        build_log_sha256=(folder / (slot+".loghash")).read_text().strip(),
                        approved_target_sha256=env["T01_APPROVED_TARGET_SHA256"])
        require(expected["artifact"] == builds[slot]["artifact"], "artifact identity")
        check_build_isolation(expected, dict(builds[slot],
            resolved_target_sha256=receipt["resolved_target_sha256"],
            using_canonical_fallback=receipt["using_canonical_fallback"]), {
                "build_log": (folder / (slot+"-build.log")).read_bytes(),
                "approved_target_sha256": env["T01_APPROVED_TARGET_SHA256"],
            })
    # This is evidence for review, never a release verdict.
    receipt["registry_checks"] = dict(validator_sha256=VALIDATOR_SHA256,
        log_slots=["previous", "candidate"], denial_count=guard["negative_checks"])
    receipt["artifact_identity_sha256"] = digest({key:receipt[key] for key in (
        "sha","artifact","build_sha256","build_log_sha256","environment",
        "approved_target_sha256","harness","run_id","attempt")})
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
