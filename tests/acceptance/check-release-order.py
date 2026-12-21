"""Check the pinned four-way release in temporary files without updating Git refs."""
import itertools
import json
import pathlib
import subprocess
import sys
import tempfile


def git(*args):
    return subprocess.check_output(["git", *args])


base, *heads = sys.argv[1:]
if len(set(heads)) != 4:
    raise SystemExit("Four distinct heads required")
paths = [set(git("diff", "--name-only", base, ref).decode().splitlines()) for ref in heads]
shared = set().union(*(left & right for left, right in itertools.combinations(paths, 2)))
if shared != {"docs/MASTER_CHECKLIST.md", "vercel.json"}:
    raise SystemExit("Unexpected shared files require integration review")
with tempfile.TemporaryDirectory() as tmp:
    folder = pathlib.Path(tmp)
    for path in sorted(shared):
        initial = git("show", base + ":" + path)
        versions = [git("show", ref + ":" + path) for ref in heads]
        (folder / "base").write_bytes(initial)
        results = set()
        for order in itertools.permutations(range(4)):
            out = initial
            for index in order:
                (folder / "current").write_bytes(out)
                (folder / "delta").write_bytes(versions[index])
                out = subprocess.check_output(
                    ["git", "merge-file", "-p", "current", "base", "delta"], cwd=tmp
                )
            results.add(out)
        if len(results) != 1:
            raise SystemExit("Integration depends on application order")
        if path == "vercel.json":
            config = json.loads(out)["git"]["deploymentEnabled"]
            for name in ("office-denial", "session-lock", "recovery-window", "private-route-headers"):
                if config.get("fix/" + name + "-dec20") is not False:
                    raise SystemExit("Automatic deployment must remain disabled")
        print(path, "24/24 orders agreed")
