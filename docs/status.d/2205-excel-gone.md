---
section: must-know
---
- #2205 (artifact session): in the artifact, Parcel writes each `import()` as a module that runs once, so an on-demand file that failed to load stays failed until the page is reloaded. `scripts/retry-excel.mjs`, part of `pnpm build:artifact`, lifts that for the Excel library only and stops the build if it finds none of its loads. `ExportXlsx` takes `kind` and `className`, and `readError` in `ui/xlsx.tsx` gives the words for a file that could not be opened. No event, seam or `KernelApi` change.
