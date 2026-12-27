## Prospect audit: a base rate per tonne is priced by weight (#1345)

A PTL rate card that prices base freight per tonne was read as a per-trip rate, so a correct invoice looked
billed many times over. The audit now prices it against the shipment weight, and a fuel percentage of that base
follows the same weight. Simulated regression in `tests/logic/prospecttest.ts`.
