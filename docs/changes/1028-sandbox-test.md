## Test the sandbox dynamic-import refusal (#1028)

`src/kernel/sandbox.ts` had no direct test in `tests/logic`. The new `sandboxtest` covers
`usesDynamicImport` spotting `import(...)` however it is spaced, not flagging a static import
or a longer name containing "import", and `runModule` refusing such code before any Worker is
made. Running module code itself needs a browser Worker, so that stays with the browser tests.
No behaviour change.
