## Test the check runner command line (#970)

`tests/logic/checkscripttest.ts` covers `scripts/check.mjs` on the paths that run nothing: with no argument it
lists the headless checks in `tests/logic` (names without the `.ts` ending) and exits 0, and an unknown name —
including a real check named with its `.ts` ending — fails naming it. No script, workflow or package change.
