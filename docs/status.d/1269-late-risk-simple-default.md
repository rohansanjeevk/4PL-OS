---
section: must-know
---
- #1269 (code session): `RiskCheck` in `kernel/mlrisk.ts` now has `used` and `levels` (one set per way) in place of `bands`
  and `simpleLeast`; `rankOpen()` ranks open shipments for both the screen and the watch, and `bandOf()` takes the way. No
  event, seam or `KernelApi` change.
