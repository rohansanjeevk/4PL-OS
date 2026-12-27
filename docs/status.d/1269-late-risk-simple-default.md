---
section: must-know
---
- #1269 (code session): `RiskCheck` in `kernel/mlrisk.ts` now has `used` and `levels` (one set per way) in place of `bands`
  and `simpleLeast`; `rankOpen()` and `standsOut()` take the way, by default the one recommended (`used`), and `bandOf()` needs it. No
  event, seam or `KernelApi` change.
