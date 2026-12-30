---
section: session-log
---
- **2026-12-31 · Muse** – #1472 Intl/format sweep: per-call `Intl.DateTimeFormat`/`NumberFormat` construction (dates with options ~62 µs, numbers with options ~27 µs, kept formatters under 1 µs) routed through `kernel/intl.ts` across 35 kernel files; intake `parseWhen` at 10,000 rows 2,084 ms → 129 ms offline (seed 1472), output byte-identical by seeded hashes captured from the old code. Plain `toLocaleString('en-IN')` left alone (already cheap); EU carbon (#1703), sensors/rules (#1701), warehouse, prospect/sheets/audit-checker lanes untouched. #1472 stays open for browser re-measure, Network idle (map lane) and `scale.spec.ts` limits at 1,000.
