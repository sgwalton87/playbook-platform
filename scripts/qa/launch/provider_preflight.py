"""Offline T01 provider evidence triage. No connections, grants, writes or verdicts."""
import json
import re
import sys

def check(report, expected):
    fields = {"revision", "plan", "statuses", "isolation", "recovery", "revocation",
              "backups", "processors", "breach_screen", "additional_cost_cents"}
    if type(report) is not dict or set(report) != fields:
        raise ValueError("Use only the redacted fields")
    if not re.fullmatch("[0-9a-f]{40}", expected) or report["revision"] != expected:
        raise ValueError("Wrong source revision")
    if report["plan"] not in ("free", "sponsored", "unknown"):
        raise ValueError("Unexpected plan classification")
    statuses = report["statuses"]
    if type(statuses) is not list or not all(s in ("ACTIVE_HEALTHY","PAUSED","UNKNOWN") for s in statuses):
        raise ValueError("Invalid project inventory")
    if type(report["additional_cost_cents"]) is not int or report["additional_cost_cents"] != 0:
        raise ValueError("No additional spend")
    receipts = ("isolation","recovery","revocation","backups","processors","breach_screen")
    seen = set()
    for key in receipts:
        item = report[key]
        if item is None:
            continue
        if type(item) is not dict or set(item) != {"kind","sha256"}:
            raise ValueError("Invalid receipt fields")
        if item["kind"] != key or type(item["sha256"]) is not str or not re.fullmatch("[a-f0-9]{64}",item["sha256"]):
            raise ValueError("Receipt mismatch")
        if item["sha256"] in seen:
            raise ValueError("Duplicate evidence reference")
        seen.add(item["sha256"])
    missing = {k:[i for i in items if report[i] is None] for k,items in {
        "M01":["isolation","recovery","revocation"],
        "M09":["backups","processors"],
        "T04":["isolation","breach_screen"]}.items()}
    return {"revision":expected,"missing_managed_evidence":missing,
            "free_slots_occupied":report["plan"]=="free" and statuses.count("ACTIVE_HEALTHY")>=2,
            "native_screen_in_free_plan":False if report["plan"]=="free" else None,
            "connected_run_authorized":False,"verdict":"HOLD"}

def unique(pairs):
    if len(dict(pairs))!=len(pairs):
        raise ValueError("Duplicate field")
    return dict(pairs)

if __name__ == "__main__":
    try:
        result=check(json.load(sys.stdin,object_pairs_hook=unique),sys.argv[1])
    except (ValueError,TypeError,IndexError,RecursionError):
        sys.exit("Invalid input. HOLD")
    print(json.dumps(result,indent=2))
    sys.exit(2)
