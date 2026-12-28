---
section: must-know
---
- #1513 (artifact session): **in Live, `put` refuses a tender with no source for its price** (`kernel/liveprice.ts`): a card at today's price,
  `tender.priced: 'typed'` (a person) or `'bid'`. Anything new that sends a tender must set one. New event `TENDER_PRICE_SET` (family
  `orders`, contributor). `projectOrders` marks older live tenders `formula`, and `legContract` does not take them for an agreement.
  `useAgreed()` always returns a context now, with `live`. No migration and no `KernelApi` change.
