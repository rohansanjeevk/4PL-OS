---
section: must-know
---
- #1506 (artifact session): `invoiceLevels()` in `kernel/moneyflow.ts` gives an invoice's billed and agreed price in whole paise, from
  `priceSteps()`; agreed is null when the freight has no contract price. The scene is `ui/InvoiceScene.tsx`, mounted once in
  `Audit.tsx` above `PriceSteps`. No event, seam or `KernelApi` change.
