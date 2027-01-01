---
section: session-log
---
- **2027-01-01 · artifact session, builder 3** – **A company's own past (#1405).** `kernel/pastlist.ts` reads and scores a shipment list (days as plain day numbers, no time zones); `ui/LateCheck.tsx` is the check, with words passed in and no kernel, so a public page can use it; `ui/PastList.tsx` is the app's wrapper. `PAST_PROMISED` in `metrics.ts` is its measure and is not the on-time rate. `kernel/pastvault.ts` and `pastreplay.ts` replay a tracking history in a worker (`ui/PastReplay.tsx`). `ui/ProspectDesk.tsx` holds the three views. Neither writes an event.
