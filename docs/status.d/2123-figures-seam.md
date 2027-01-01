---
section: must-know
---
- #2123 seam: `actingAlone` now lives in `kernel/agents/actingalone.ts`, not
  `kernel/agents/figures.ts` (which re-exports it). Anything the entry reaches must import it from
  actingalone.ts; do not import `kernel/agents/figures.ts`, `kernel/triage.ts` or
  `kernel/outreach.ts` statically from anything the entry reaches, or they return to the first
  screen (firstscreentest pins this).
