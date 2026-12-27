---
section: must-know
---
- #1490 (Muse): `SpotBid` gains `mandateWithdrawn?: true`; `bidMandateWithdrawn` in `kernel/spot.ts` reads the field or the words older bids carry in their note, and both the projection and `spotAwardErrors` refuse its award. `scoreDeals` is now async and runs every deal through the signed conversation (`pnpm check outsideagentscore` prints 240 a seed; the unit test uses 60). `Agreement` carries the two signed mandates, and `afterAgreement` checks a change against them. No new event type, no migration.
