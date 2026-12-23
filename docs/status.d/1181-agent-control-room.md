---
section: must-know
---
- #1181 (artifact session): agents' control room, **Ops room → Everyday work** (`ui/AgentDesk.tsx`, tab id `agents` of `ops`). `KernelApi` gains
  `agentBook`. `ui/AgentRuns.tsx` runs every duty with a `load` each five minutes while the app is open, in one tab. A duty that states `saves` on
  an action (minutes, and the assumption) appears in "Time saved". New need `agents` on the Operations home.
