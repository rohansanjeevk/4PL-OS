---
section: must-know
---
- **Agents' quick looks (#2128):** `quickCheck` in `kernel/agents/gate.ts` (`{ on, misses }`) compares every quick answer
  (`proposeChanged`, an unchanged last look, `draftStands`) with a full `propose`. A duty with a quick path must pass
  `quickpathstest`. Practice runs with agents now give different events from before #2128: the earlier ones came from quick
  answers that were wrong. Runs without agents are unchanged.
