---
section: must-know
---
- #2123 (Muse): `sources.market` is a load seam now, not the provider list. Other builders:
  `await sources.market.load()` for the providers, and register a new provider in
  `kernel/marketproviders.ts`; do not import `kernel/market.ts`, `kernel/raterequest.ts` or
  `kernel/spend.ts` statically from anything the entry reaches, or they come back into the first
  screen — `tests/logic/firstscreentest.ts` fails if they do.
