---
section: session-log
---
- **2026-12-22 · Muse** – #997 security summary command line: `--help`/`-h` prints usage and exits 0 before any check, `--backend` unchanged, any other argument exits 2 naming it; `tests/logic/securitysummarytest.ts` covers help, a `--backnd` typo, an unknown option after `--backend` and a positional argument without running the real checks. No workflow, migration, secret or server change; CI is the check for the full suite.
