---
section: must-know
---
- Do not import `kernel/rfq.ts` statically from anything the entry reaches (#2123): read the tender projection, the award checks, the rate cards, the counter limits and the tender event family from `kernel/rfqseam.ts`, or load the bid ranking, carrier performance, practice bids and sheet reader from a screen that already loads on demand.
