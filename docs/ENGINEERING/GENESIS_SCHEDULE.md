# Scheduled Genesis drafts

Playbook OS Engineering · Updated 2026-12-14

## Purpose

The [workflow](../../.github/workflows/genesis-cycle.yml) proposes at most one student checklist per Tuesday at 09:17 UTC once merged into main. Queue eligibility, compatible screens and existing proposals constrain selection. Controls are local to the page. No merge, release or signed mission dispatch is requested.

## Operations

Branch pushes to the named setup branch and manual runs only prepare a candidate. Scheduled runs can open drafts using the repository token if GitHub Actions is permitted to create pull requests. The writer runs in a separate job and checks the base, eligibility, exact markup and file digest before pushing. A failed PR creation can leave an agent branch. Inspect that branch before retrying. GitHub may suppress downstream workflows on token-created events. Check CI explicitly before merging a draft.

The workflow requires a public repository, standard Linux runners, a pinned [PBOS runtime](https://github.com/sgwalton87/PBOS-CORE/tree/2d22d9cde80c3e59eded68cd5dff7c1e55ed8fd2) and a checksum-verified public model. No paid model API, storage upload or always-on host is configured. Public schedules may pause after 60 days of inactivity. To stop future runs disable this workflow. Revert its commit to remove it. Remove the setup branch preview exclusion before merge.

## Related documents

[Requirement matrix](../INTELLIGENCE/PLAYBOOK_TRACEABILITY_MATRIX.md) · [Release process](../RELEASE_PROCESS.md)
