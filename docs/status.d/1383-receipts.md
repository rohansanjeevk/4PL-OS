---
section: must-know
---
- #1383 (fourth builder): `kernel/receipt.ts` makes a receipt for one agent proposal and `tools/verify-receipt.mjs` checks it. The
  checker repeats the rules of `agents/gate.ts` on purpose: **a changed gate rule is changed there too**. A new kind of line needs
  a case in `clientCopy`, or a client could see it. No event, seam or `KernelApi` change.
