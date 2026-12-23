---
section: must-know
---
- #1181 (artifact session): the agents' contract, `src/kernel/agents/` (guide: `docs/AGENTS.md`). New events `AGENT_PROPOSED`, `AGENT_DECIDED`,
  `AGENT_DONE`, `AGENT_COMPARED`, `AGENT_OUTCOME`, `AGENT_MODE_SET`, `AGENT_LIMITS_SET`, `AGENT_STOPPED`, `AGENT_RESUMED`; the mode, limits and
  resumed ones are admin only and wait in `ADMIN_ONLY_AWAITING_DB` (**code session**: #1191). `KernelApi` gains `runAgents`, `decideAgent`,
  `setAgentMode`, `setAgentLimits`, `stopAgents`, `resumeAgents`, `agentFacts`. `put` refuses any event whose actor starts `desk:` unless the gate
  allows it, and anything a stopped agent writes alone. `AgentId` in `ops.ts` now has nine members; use `ROOM` for the six in the ops room.
