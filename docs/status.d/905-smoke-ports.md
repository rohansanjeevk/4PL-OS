---
section: session-log
---
- #905 (agent team): `tests/browser/smoke*.py` removed; new specs `intake`, `twin`, `evolution`, `story` cover what
  was not already covered (mapping in `docs/changes/905-smoke-ports.md`). `story.spec.ts` runs the guided story in
  real time and waits up to 5 minutes for the radar. No event, seam or `KernelApi` change.
