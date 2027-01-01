---
section: must-know
---
- #1624 (artifact session): `openDoor(id)` in `ui/useDoor.ts` opens a newcomer's task from anywhere, and `ui/Doors.tsx` carries it out
  with the kernel's own commands, in the sandbox only. The agents' door records a `WORLD_EVENT` that began a day ago, so that the
  radar finds it at once. The demo command `ops-convene` takes an incident `id` too. The tab id is still `prospect`; the shipper
  edition no longer hides it. `ProspectAudit` takes `runSample`.
