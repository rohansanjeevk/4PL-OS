## Security summary script: --help is safe and a typo fails (#997)

`scripts/security-summary.mjs` now checks its arguments before any check runs: `--help` prints the usage and exits without starting an audit, and an unknown option such as a typo of `--backend` fails naming it instead of silently skipping the row-level security tests. A new logic test covers the refusals without running the real checks. No check, output or exit code for a valid run changes.
