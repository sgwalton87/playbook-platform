# T02 validation environment

Release engineering · December 23, 2026

The [CI validation job](../.github/workflows/ci.yml) uses inert loopback values during lint, audit control, tests and build. Both public configuration variables must be present to prevent the [configuration resolver](../lib/supabase/publicConfig.ts) from selecting the shared project. The localhost Scholar job provisions its own disposable stack. This workflow change requires candidate impact review before use. It does not certify a build or authorize deployment.

The validation job installs Chromium from the locked Playwright package. The Compass browser test uses a synthetic issuer and checks the visible record before and after withdrawal. The test job keeps the default console output and checks a temporary Vitest JSON report with [verify-ci-report.mjs](../scripts/qa/verify-ci-report.mjs). Missing withdrawal evidence, skipped tests, incomplete assertions and inconsistent counts fail validation. The report stays on the runner.

The existing database, audit, localhost Scholar and public browser controls remain required. Before release engineering selects a new candidate, assess the configuration change against T01 and all affected dependencies. Do not assign the new validation result to the prior revision.
