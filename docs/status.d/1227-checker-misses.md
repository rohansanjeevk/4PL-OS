---
section: must-know
---
- #1227 (artifact session): the Checker's `CheckFacts` takes an optional `archived` map (as `AgentFacts`), and it reads `AUDIT_TOLERANCE_SET`, `DOCK_SETUP_SET`,
  `DOCK_CANCELLED` and `CONTAINER_RETURNED`. No new event, seam or `KernelApi` member. The held-out faults of #1189 are now known kinds in
  `kernel/checkerplants.ts`; `tests/logic/checkerheldouttest.ts` holds the third round, at 23%. Next: #1242.
