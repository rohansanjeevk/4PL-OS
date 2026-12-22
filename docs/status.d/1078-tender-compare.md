---
section: must-know
---
- #1078 (artifact session): `legTime` also returns `spans` (drive, stop, rest and wait in order), kept on a trip plan's
  `StopParts.spans` (optional); re-planning proposals do not store them. `closedSpans` in `roadtime.ts` gives the hours
  no-entry windows hold between two moments. `ui/BidCompare.tsx` takes plain rows (`kernel/bidcompare.ts`), so another
  screen comparing carriers can use it. Practice bids now have `transitDays`. No new event and no `KernelApi` change.
