---
section: must-know
---
- #2123 (Muse): `sources.market` is gone. Other builders: read the market rate sources as
  `marketProviders` from `kernel/marketproviders.ts`, and add a new provider there; do not import
  `kernel/market.ts`, `kernel/raterequest.ts` or `kernel/spend.ts` statically from anything the
  entry reaches, or they come back into the first screen — `tests/logic/firstscreentest.ts` fails
  if they do.
