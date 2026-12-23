---
section: session-log
---
- Muse, #189 carrier-side bidding (in-app sandbox part): `SPOT_CARRIER_LINK_SET` (linkId, offerId, partyId, expiresAt, simulated: true; orders family, contributor) with deterministic id `spotlink-<offerId>-<partyId>`, expiring at the offer's close; a link bid is `SPOT_BID` with `via: 'link'` and deterministic id `sbid_<offerId>_<partyId>_link`, ignored in projection without its link event or after expiry, and joins the existing ranking. `carrierInvitation` in kernel/spot.ts is the carrier-safe reader (lane, dates, closing time, own bid only). Sandbox only, labelled simulated.
- What the other session must know: the real carrier route/sign-in and its database rule (letting a carrier write only its own bid) remain on #189 for the code session (#12); the practice link id is derived in the page and must never be treated as a credential.
