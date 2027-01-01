---
section: session-log
---
- Master data items queue filter (#2066, part of #564): `filterProducts` in `kernel/product.ts` (needs attention / no size / no weight / handling marked / size and weight on file / all items, by the same size, weight and handling facts each row states), filter row with distinct Queue: accessible names and shown count over the item list, logic test pinning the attention/complete partition and the both-at-once case. The filter changes only which items are shown; items, guesses and editing unchanged. No new events.
