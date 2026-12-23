---
section: must-know
---
- #1190 (artifact session): new events `ROUTINE_TAUGHT` and `ROUTINE_RETIRED` (`agents/taughtlist.ts`, family `automation`), new `KernelApi` members `teachRoutine` and `retireRoutine`. `DutyId` now includes `<desk>.taught-<hash>`: `DUTIES[id]` and `isDuty` answer for them, but `DUTY_IDS` lists only the duties in code. A runner must add `taughtToRun(events, book)`; the scheduled worker (#1191) needs the same line, and `guardTaught` beside `guardAgents` if it ever writes one. No migration.
