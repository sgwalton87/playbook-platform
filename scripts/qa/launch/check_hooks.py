"""Compare pinned GitHub trees against the existing launch manifest. No registry writes."""
import json
import re
import subprocess
import sys
from pathlib import Path

def tree(sha):
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Use a full commit ID")
    endpoint = "repos/sgwalton87/playbook-platform/git/trees/" + sha + "?recursive=1"
    data = json.loads(subprocess.check_output(["gh","api",endpoint],timeout=60))
    if data.get("truncated") is not False:
        raise ValueError("Incomplete tree")
    return {item["path"]:item["sha"] for item in data["tree"] if item["type"]=="blob" and item["mode"] in ("100644","100755")}

def compare(cases, prior, candidate, baseline):
    if sorted(c["case_id"] for c in cases)!=["T%02d"%i for i in range(1,33)]:
        raise ValueError("Require exactly T01 through T32")
    hooks = {}
    for c in cases:
        for p in c["evidence_hooks"]:
            hooks.setdefault(p,[]).append(c["case_id"])
    rows=[]
    for path,ids in sorted(hooks.items()):
        state=("absent-both" if path not in baseline else "absent-candidate") if path not in candidate else (
            "candidate-only" if path not in baseline else "identical" if candidate[path]==baseline[path] else "changed")
        rows.append(dict(path=path,cases=ids,state=state,prior=prior.get(path),candidate=candidate.get(path),baseline=baseline.get(path)))
    gaps=[r for r in rows if r["state"].startswith("absent")]
    return dict(paths=rows,missing=len(gaps),prior_missing=sum(r["prior"] is None for r in rows),
                blocked_cases=sorted({i for r in gaps for i in r["cases"]}),
                changed=sum(r["state"]=="changed" for r in rows),evidence_only=True)

if __name__=="__main__":
    prior, candidate, baseline = sys.argv[1:]
    cases=json.loads(Path(__file__).with_name("manifest.json").read_text())["cases"]
    report=compare(cases,tree(prior),tree(candidate),tree(baseline))
    report["commits"]=dict(prior=prior,candidate=candidate,baseline=baseline)
    print(json.dumps(report,sort_keys=True,indent=2))
