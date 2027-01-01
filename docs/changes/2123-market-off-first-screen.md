## `/?try` first screen: market rate sources stay off it (#2123)

After the workload helpers, the next largest part of the first screen it never shows was the market
rate sources: `sources.ts` registered `logMarket` and `rateRequestMarket` as `sources.market`,
pulling `market.ts`, `raterequest.ts` and `spend.ts` into the first download although only the
screens that show the market beside contracted rates (rate cards, container choice, freight audit,
lane tenders) read them, through `MarketBeside.tsx`. The providers are now registered in
`kernel/marketproviders.ts` behind a `sources.market.load()` seam, which `MarketBeside.tsx`
awaits, so they arrive with those screens and every figure is read exactly as before. `tests/logic/firstscreentest.ts` pins that no
static import reaches the three files from the entry.

Measured with a local artifact build before and after (index.html + script + stylesheet, same
checkout; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) to 1,479,250 bytes (1,445 KB), about 17 KB less before the
first paint. Stubbing the seam out measured the same saving (17,630 bytes of script); the
should-cost inputs (about 11 KB) and the denied-party list (about 4.5 KB) were measured smaller
and stay for later parts.
