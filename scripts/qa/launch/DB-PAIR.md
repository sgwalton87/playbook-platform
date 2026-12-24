# Database job evidence for T02 and T03

Playbook Release Engineering • December 22, 2026

Use this read-only supplement to check two existing Database Certification dispatches. The regular check_ci.py inspection and all independent release checks still apply. Do not dispatch jobs with this tool.

## Offline checks

From scripts/qa/launch, run `python3 -B -m unittest test_ci test_db_pair`. These tests use synthetic metadata and never contact GitHub.

## Collect evidence

Once an isolated candidate is eligible, use an authorized GitHub CLI session with read access. Supply the full candidate SHA, branch name and two previously recorded workflow run IDs in order.

    python3 -B check_db_pair.py "$HEAD_SHA" "$BRANCH" "$FRESH_RUN" "$LEGACY_RUN"

Both runs must be from workflow_dispatch. The fresh run has legacy_activities off. The upgrade run has it on. This tool infers the path from step outcomes in the pinned workflow. It checks the actual checkout and canary diagnostic in each job log without writing logs to disk. A changed workflow requires separate review of the full contract, including legacy conditions. Never update the digest just to make the check pass.

A zero exit means the receipts are complete for inspection. Every result remains HOLD. This does not demonstrate schema parity, provider behavior, restoration or independent acceptance. Record only redacted results with the run URLs in the existing tracker. If a run or attempt changed, reconcile the current evidence before proceeding. Do not rerun a failed assertion automatically.

Related files include check_ci.py and .github/workflows/database-certification.yml at local QA revision c74f26041ec9001570e89236180e95f90e0dee05. The [launch map](https://docs.google.com/document/d/1yGB1bxTvnubKoU2rSAzoMq15MgAlVHVQFWcJJyx7X2s/edit) governs the connected sequence.
