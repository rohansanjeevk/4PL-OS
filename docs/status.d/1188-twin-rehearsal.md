---
section: must-know
---
- #1188 (artifact session): rehearsals, `kernel/agents/rehearse.ts` (guide: `docs/AGENTS.md`, "Try it in the twin first"). `DutyModule` gains the optional
  `trial`, `ActionInfo` the optional `rehearse`, `Proposal` and `BookingProposal` the optional `rehearsal`; `GateCtx` and `BookingCtx` gain `rehearsed`.
  An action that writes a type in `MOVES` (`registry.ts`) is never done alone unless the twin showed it better in the last hour. New worker task
  `rehearse`; `runTwin` takes `allow` (hours late allowed, by shipment). New job in `EXISTING`: `twin.rehearse`. No new event type. **Code session** (#1191): a scheduled run gets no result
  until it calls `trialsNow` and `rehearseAll` in small batches; until then these proposals wait for a person.
