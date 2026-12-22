## Test the check-bundle command line (#966)

`tests/logic/checkbundletest.ts` runs `scripts/check-bundle.mjs` on temporary folders: a minimal publishable folder passes, and broken folders fail naming the problem — missing index, unserved extension, `_`/`.` names, missing vendored file, absolute or missing reference, missing hashed chunk, and a script from an outside host. No script, workflow or publishing change.
