# T01 disposable application rollback

Release engineering • 2026-12-23

This [QA workflow](../../.github/workflows/t01-isolated.yml) runs only on changes to the QA harness on qa/combined-559-dec22. The [runner](../../scripts/qa/t01-isolated.sh) checks out frozen application sources separately from orchestration. The app account has loopback-only connectivity and no provider credentials. Supabase and local mail capture are discarded at teardown.

Inspect the frozen and previous Git trees, migration digest, build hashes and four revision probes before recording a verdict. Require a successful cleanup. A failure stops dependent tests. Do not rerun an assertion failure. A changed candidate or fixture requires a new review.

The prior application is the tested #559 QA revision. The same fresh candidate database remains in place throughout. This does not validate database restoration, authenticated learner journeys, managed services or production deployment. See [the isolation rules](../recovery/SYNTHETIC-AUTH-ISOLATION.md).

Rollback uses a fresh extraction of a runner-owned archive for each start. Check both the archive checksum and the restored tree before serving. Run `bash scripts/qa/test-t01-restore.sh` on Linux to verify mutable working copies and two corruption cases without starting any service.
