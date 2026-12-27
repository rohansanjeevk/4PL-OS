---
section: must-know
---
- #1402 (artifact session): `kernel/prospectratespdf.ts` turns placed PDF text (`docscan.ts` `readPdfPlaced`, unchanged) into the prospect audit's own rate table (`rateRows`), so `readProspectRates` is still the only reader of rates. In `kernel/prospect.ts`, a surcharge row with Per as clause is allowed and not checked (it was a finding before), `ANY_CHARGE` allows every unlisted charge, and surcharges priced by equipment count as clause rows. `prospectpdf.ts` only exports more of its helpers. No event, seam or `KernelApi` change. `tests/fixtures/rates` holds fifteen made-up sheets with what each page says (`truth.json`); `tests/logic/_ratescore.ts` marks a reading against it, so a new layout is a file and an entry.
