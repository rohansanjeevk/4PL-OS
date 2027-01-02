---
section: must-know
---
- #2205 (artifact session): in the artifact, Parcel writes each `import()` as a module that runs once, so an on-demand file that failed to load stayed failed until the page was reloaded. `scripts/retry-loads.mjs`, part of `pnpm build:artifact`, lifts that for every load in the page, and stops the build if Parcel writes one in a shape it doesn't know. An `import()` there gives an object with `then`, `catch` and `finally`, not a `Promise` itself. React's `lazy` also keeps a failure: screens made with `on` in `ui/screens.tsx` can be tried again, a `lazy` of your own inside a screen can't. `ExportXlsx` takes `kind` and `className`, and `readError` in `ui/xlsx.tsx` gives the words for a file that could not be opened. No event, seam or `KernelApi` change.
