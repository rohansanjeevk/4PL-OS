---
section: must-know
---
- #862 (orchestration session): a new event module's line in the `KernelEvent` union (`kernel/types.ts`) and in the
  imports and `EVENT_FAMILY` list of `kernel/securitypack.ts` goes in its alphabetical place, not at the end.
  `registryordertest` names a line that is out of order. No event, seam or `KernelApi` change.
