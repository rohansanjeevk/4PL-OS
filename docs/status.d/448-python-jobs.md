---
section: must-know
---
- #448 (cloud builder), part one: new `src/kernel/pyjobs.ts` with `buildJobInput()` (sandbox only, throws for live)
  and `checkJobResults()`, the checks the ingest function must run before writing any job result. The Python jobs
  are in `jobs/python/` and run in `.github/workflows/python-jobs.yml` (no secret, simulated data, artifact only).
  **Code session:** the ingest function, its job secret, result event types (map their family in
  `kernel/eventfamily.ts`) and the Forecasts screen are yours; reuse `checkJobResults()`. No event, seam or
  `KernelApi` change yet.
