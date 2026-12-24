"""Read-only Section 10.8 historical role bindings. Never issues a run receipt."""
import json
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
HISTORY = "pbos/readiness/048-canon-journeys.json"
REGISTRY = "lib/roles/registry.ts"
NAV = "lib/navigation/roleNavigation.ts"
SIGNUP = "tests/acceptance/role-signup-email-verification.spec.ts"
ACTIVATION = "tests/acceptance/role-onboarding-activation.spec.ts"
CI = ".github/workflows/profile-recovery-isolated.yml"
STAFF = {"founder": ("FOUNDER", "/founder", "tests/unit/auth/founder-access.test.tsx"),
         "admin": ("PLATFORM-ADMIN", "/admin", "tests/unit/office/sections.test.ts")}
ALIASES = {"family": "PARENT-GUARDIAN", "educator": "TEACHER-EDUCATOR",
           "coach": "HIGH-SCHOOL-COACH", "college-coach": "COLLEGE-COACH-RECRUITER",
           "transition-youth": "TRANSITION-AGED-YOUTH", "athlete-abroad": "ATHLETES-ABROAD",
           "district": "DISTRICT-SCHOOL-ADMIN", "other": "COMMUNITY-PARTNER"}
OLD = {"high-school-counselor": "/educator-os", "coach": "/educator-os",
       "college-coach": "/university-os", "college-admissions": "/university-os",
       "transition-youth": "/dashboard", "other": "/pending"}


def require(condition, label):
    if not condition:
        raise ValueError(label)


def git(*args):
    return subprocess.check_output(["git", *args], cwd=HERE.parents[2], text=True)


def sources(sha):
    require(re.fullmatch("[0-9a-f]{40}", sha), "full candidate SHA required")
    require(git("rev-parse", sha+"^{commit}").strip() == sha, "candidate mismatch")
    files = {line.split("\t", 1)[1] for line in git("ls-tree", "-r", sha).splitlines()
             if line.startswith(("100644 blob ", "100755 blob "))}
    needed = [HISTORY, REGISTRY, NAV, SIGNUP, ACTIVATION, CI, "lib/office/sections.ts"]
    needed.extend(item[2] for item in STAFF.values())
    require(set(needed) <= files, "missing role source or test")
    return files, {p: git("show", sha+":"+p) for p in needed}


def bind(files, src, manifest):
    cases = {c["case_id"]: c for c in manifest["cases"]}
    require(len(manifest["cases"]) == 32 and set(cases) == {"T%02d" % n for n in range(1, 33)},
            "annex changed")
    require("T04" in cases["T05"]["dependencies"], "T05 lost T04")
    def unique(pairs, count, name):
        require(len(pairs) == len(dict(pairs)) == count, name)
        return dict(pairs)
    roles = unique(re.findall(r'^\s*"?([\w-]+)"?: \{ label: .*?osRoute: "([^"]+)", onboarding: true',
                              src[REGISTRY], re.M), 15, "registry drift")
    nav = unique(re.findall(r'^\s*"?([\w-]+)"?: \{\s*home: "([^"]+)"', src[NAV], re.M),
                 15, "navigation drift")
    require(nav == roles and len(set(roles.values())) == 15, "role destination mismatch")
    require('if (isPlatformOperatorRole(role))' in src[NAV] and
            '=== "founder" ? "/founder" : "/admin"' in src[NAV], "operator navigation")
    sections = re.findall(r'\{id:"([a-z-]+)",title:', src["lib/office/sections.ts"])
    require(len(sections) == 14 and set(sections) == set(
        "overview people verification schools colleges partners courses events opportunities "
        "communications support reports security health".split()), "M43 sections")
    items = json.loads(src[HISTORY])["productJourneys"]
    history = unique([(x["journeyId"], x) for x in items
                      if x["journeyId"].startswith(("ONBOARDING-", "OS-"))], 32, "journey IDs")
    # Source markers only. A check still needs executable, exact-build evidence.
    for path, markers in {
        SIGNUP: ["Object.keys(PLAYBOOK_ROLES)", "for (const role of roles)",
                 "assertLocalSyntheticAuthTarget();", 'PBOS_QA_FULL_ONBOARDING === "YES"',
                 "expect(completion.status()).toBe(202)", "PLAYBOOK_ROLES[role].osRoute",
                 "toHaveURL(destination", "other => other !== role", "toBe(403)",
                 "PLAYBOOK_ROLES[neighbor].osRoute", "assertProfileWidgets(page",
                 'expect(firstName).toHaveValue("Returned")'],
        ACTIVATION: ['for (const role of ["family", "brand-partner"] as const)',
                     'PLAYBOOK_ROLES[role].osRoute', 'community_safety_agreed: true'],
        STAFF["admin"][2]: ["sections.map(s=>s.id)", "toBe(14)"],
        STAFF["founder"][2]: ["rejects a learner"]
    }.items():
        require(all(marker in src[path] for marker in markers), "review assertions in "+path)
    steps = re.split(r'(?m)^\s*- name:', src[CI])
    for project in ("chromium", "mobile", "tablet"):
        require(any(SIGNUP+" --project="+project in step and
                    (project != "chromium" or 'PBOS_QA_FULL_ONBOARDING: "YES"' in step)
                    for step in steps), "workflow drift "+project)
    rows = []
    for role, route in list(roles.items()) + [(k, v[1]) for k, v in STAFF.items()]:
        require("app"+route+"/page.tsx" in files, "missing page "+route)
        staff = role in STAFF
        slug = STAFF[role][0] if staff else ALIASES.get(role, role.upper())
        for prefix in (["OS"] if staff else ["ONBOARDING", "OS"]):
            key = prefix+"-"+slug
            item = history.pop(key, None)
            require(item is not None, "unmapped "+key)
            old = item["specification"]
            require(old == "tests/acceptance/pbos-"+key.lower()+".spec.ts", "spec drift "+key)
            previous = None
            if prefix == "OS":
                match = re.search(r" at (/\S+): role-specific", item["canonicalCoverage"])
                require(match and match[1] == OLD.get(role, route), "review historic route "+role)
                previous = match[1]
            hooks = [STAFF[role][2]] if staff else [SIGNUP]
            if role in ("family", "brand-partner"):
                hooks.append(ACTIVATION)
            tests = ["T05", "T18", "T31"]
            tests.insert(0, ("T16" if role == "founder" else "T17") if staff else "T04")
            rows.append(dict(journey=key, role=role, route=route, historical_route=previous,
                             legacy_path=old, legacy_present=old in files, cases=tests,
                             references=hooks, scope="unit only" if staff else "shared browser source",
                             required="scoped action and recovery" if prefix == "OS" else
                             "module resume, agreement versions and re-signing", status="HOLD"))
    require(not history and len({r["legacy_path"] for r in rows}) == 32, "incomplete mapping")
    return rows


if __name__ == "__main__":
    sha = sys.argv[1]
    rows = bind(*sources(sha), json.loads((HERE/"manifest.json").read_text()))
    print(json.dumps(dict(candidate=sha, evidence="static only", bindings=rows), indent=2))
