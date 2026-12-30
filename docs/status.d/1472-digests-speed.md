---
section: session-log
---
- **2026-12-31 · Muse** – #1472 Digests speed: `dataQuality` skips shipments with no check that can land in its 28-day window (step times, actual reports and silent open steps all ruled out first), tracks the previous reported step instead of slice/reverse per step, and `canonicalRef` returns an unmerged id without building a set. Offline at 10,000 shipments data quality about 99 → 28 ms median, digest pipeline about 256 → 192 ms; scores and digests identical by seeded hash (`scale1472digeststest`). No event, seam or `KernelApi` change. #1472 remains open for My work first-open, Network idle (map lane), scale.spec.ts limits and the browser re-measure.
