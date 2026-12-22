## Test uncovered parcel and lanes exports directly (#1128)

Added `tests/logic/parcellaneexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/parcel.ts` and `src/kernel/lanes.ts` that the worked-example tests did not import directly: service identity, pincode cleaning and checks, service validation, delivered-parcel selection, label codes, and the modules' constants, event family, audit-flag labels and sheet header; lane id shape, leg ends, client openness, per-mode leg milestones, the lane book and its ends. No behaviour change.
