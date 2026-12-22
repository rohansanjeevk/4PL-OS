## Status-page script: --help is safe and a typo fails (#1006)

`scripts/status-page.mjs` now checks its arguments before reading or writing: `--help`/`-h` prints the usage and
exits 0, an unknown option or the wrong number of arguments exits 2 naming the problem, and the three positional
arguments keep their meaning and output. `statuspagetest` covers help, a misspelt option and an extra argument.
