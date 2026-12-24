"""Offline preparation. Reject the wrong revision, sparse sources and stale tooling."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

PACKAGES = ("next", "typescript", "vitest", "react", "eslint", "@electric-sql/pglite")


def inspect_source(root, expected):
    root = Path(root).resolve(strict=True)

    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args])

    if not re.fullmatch("[0-9a-f]{40}", expected) or git("rev-parse", "HEAD").decode().strip() != expected:
        raise ValueError("Wrong source revision")
    if git("rev-parse", "--show-prefix").strip():
        raise ValueError("Use the checkout root")
    entries = git("ls-files", "-v", "-z").split(b"\0")[:-1]
    if not entries or any(not entry.startswith(b"H ") for entry in entries):
        raise ValueError("Incomplete or hidden index entries")
    if git("status", "--porcelain", "--untracked-files=all"):
        raise ValueError("Uncommitted changes")
    if any((root / name).exists() for name in (".env", ".env.local", ".env.production",
                                               ".env.production.local", ".env.test", ".env.test.local")):
        raise ValueError("Environment file present")
    for name in ("app/dashboard/page.tsx", "lib/roles/registry.ts", "lib/supabase/publicConfig.ts"):
        if not (root / name).is_file():
            raise ValueError("Required source absent")
    raw = (root / "package-lock.json").read_bytes()
    packages = json.loads(raw)["packages"]
    versions = {}
    for name in PACKAGES:
        key = "node_modules/" + name
        path = (root / key / "package.json").resolve(strict=True)
        if not path.is_relative_to(root / "node_modules"):
            raise ValueError("External dependency")
        actual = json.loads(path.read_bytes())
        if actual["name"] != name or actual["version"] != packages[key]["version"]:
            raise ValueError("Dependency mismatch " + name)
        versions[name] = actual["version"]
    return dict(sha=expected, tracked=len(entries), versions=versions,
                lock_sha256=hashlib.sha256(raw).hexdigest(), gate="HOLD")


if __name__ == "__main__":
    try:
        _, folder, sha = sys.argv
        print(json.dumps(inspect_source(folder, sha), sort_keys=True))
    except (ValueError, OSError, KeyError, TypeError, subprocess.CalledProcessError):
        sys.exit("Source preflight incomplete. HOLD")
