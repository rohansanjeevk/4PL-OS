---
section: must-know
---
- #1182 (artifact session): the duty `lead.exceptions` is built (`kernel/leadexceptions.ts`, `kernel/agents/lead.ts`). No new event type, seam or
  `KernelApi` member. `clear` may write `MILESTONE`, `EXC_COMMENT` and `EXC_RESOLVE`; `chase` writes `OUTREACH_DRAFTED` only; `correct` and `brief`
  write nothing. **Code session** (#1191): the worker has no radar incidents in its facts unless it computes them, and then nothing is linked.
  Exceptions raised by the radar or by self-written rules get no proposal: they are decided once, on the Radar.
