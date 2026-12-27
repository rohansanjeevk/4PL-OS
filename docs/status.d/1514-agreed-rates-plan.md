---
section: must-know
---
- #1514 (One plan builder, cloud): `kernel/planprices.ts` is what the one plan prices a load at, on top of `legOffers()` and `contractPrice()`
  (#1499). `PlanInput.agreed` holds the rate cards; without it every client is at practice prices, so the practice year is unchanged. A choice has
  `tariff` (the client) where it is priced at that client's rates, and only its orders may use it; `Book.noRate` lists the orders left out.
  `findConsolidations()` has a new last argument and `PoolContext` a new field, both the same rate cards; a group with `noRate` has no
  known saving (its `costTogether` is there only where the shared load itself has a rate), so check it before showing money. `sharedOffers()`
  (#1469) takes the rate cards too, and gives no offers where a client has no rate. `useAgreed()` moved to `ui/useAgreed.ts`. `contractPrice()` gives none for a load with an approved trip of several
  stops: a card's extra per stop is not used for that yet.
