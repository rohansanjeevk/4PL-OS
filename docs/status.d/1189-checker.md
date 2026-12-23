---
section: must-know
---
- #1189 (artifact session): the Checker, `kernel/checker.ts` (pure). **New event** `AGENT_CHECKED {duty, by: 'rules' | 'ai', items: [{proposalId, faults}], ai?}`,
  family `automation`, actor `desk:checker`. `KernelApi` gains `lookAgain(proposalId)`. The gate's `doneEvents`/`aloneNow` with nobody approving, `proposalWaits`,
  `autopilotWaits` (bookings; its `next` takes an optional `partyId`) and `decisionEvents` with `auto` now refuse or leave out what it faults; `decisionEvents` returns no events when every move is held back.
  A stop on `checker` stops all three. **Code session** (#1191): the worker gets the same rules through the gate; `server/mcp/actions.ts` counts waiting
  moves from what the limits allowed, so its message can say one too few when the Checker holds a move back (#1226).
