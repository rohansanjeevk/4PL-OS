## Note-files check: command line refusals are tested (#974)

`tests/logic/notefilestest.ts` now also covers the command line of `scripts/check-note-files.mjs` beyond the passing paths: `--help` prints the usage and passes, an unknown option fails naming it, and `--issue` without a positive number fails naming that. When the check is wired into CI, a typo in the workflow cannot look like a pass. No script or workflow change.
