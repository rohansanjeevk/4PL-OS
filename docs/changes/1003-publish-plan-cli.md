## Publish-plan script: --help is safe and a typo fails (#1003)

`scripts/publish-plan.mjs` now checks its arguments before reading the folder or the current-paths file: `--help`/`-h` prints the usage and exits 0, while an unknown option (including a `--currnet` typo), an extra positional argument, a repeated `--current`, or `--current` without its file fails with exit 2 naming the problem. Valid runs and the plan output are unchanged, and `publishplantest` covers the refusals.
