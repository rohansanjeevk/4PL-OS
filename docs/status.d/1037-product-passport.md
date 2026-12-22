---
section: must-know
---
- #1037 (artifact session): battery passport preparation file, sandbox only (`kernel/passport.ts`, `ui/Passport.tsx`),
  built from the item custody record. No new event type, seam or `KernelApi` member. `#passport=<shipment id>.<line>` is a
  new address the shell reads (`kernel/passportlink.ts`), and the search box reads `4PLDPP/<shipment id>/<line>`. The data
  point list follows version 3.2 (19 October 2026) of the Commission's document: check it against the 18 December edition.
