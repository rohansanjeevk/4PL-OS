---
section: must-know
---
- #2123 (Muse): `sources.tariff` is now a `load()` seam, not `table()`. Do not import `kernel/tariff`
  statically from anything the entry reaches; screens that show duty import `dutyTable` from
  `kernel/tariff.ts` directly.
