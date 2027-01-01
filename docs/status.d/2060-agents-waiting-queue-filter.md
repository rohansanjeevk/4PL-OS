---
section: session-log
---
- Agents waiting-for-a-person queue filter (#2060, part of #564): `filterWaitingProposals` in `kernel/agents/book.ts` (needs attention / spends money / contacts someone / spends nothing, contacts nobody / all waiting, by the money and contacts facts each card states), filter row with distinct Queue: accessible names and shown count over “Waiting for a person”, logic test pinning the attention/quiet partition and the cost-not-known case. The filter changes only which proposals are shown; proposing, approving, refusing and acting alone unchanged. No new events.
