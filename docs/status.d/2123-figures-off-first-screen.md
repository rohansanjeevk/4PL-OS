---
section: session-log
---
- #2123 (Muse): agents' figures off the first screen. `actingAlone` moved from
  `kernel/agents/figures.ts` to `kernel/agents/actingalone.ts` (figures.ts re-exports it); the header
  chip imports the light file, so figures/triage/outreach arrive with the agents screens.
  First screen 1,496,880 -> 1,482,191 bytes on the pre-#2191/#2193/#2181 base; pinned in
  firstscreentest.
