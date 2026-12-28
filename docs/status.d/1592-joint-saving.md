---
section: must-know
---
- #1592 (artifact session): in a plan, a move's `avoidedInr` is what it adds to the moves before it on the same shipment (`onTop`); on the table (`candidates`) it is what it avoids alone. Do not add up `avoidedInr` yourself: use `savingOf` in `kernel/jointmoves.ts`, which also reads older plans. `Plan.sets` holds the sets priced together. No new event type.
