---
section: must-know
---

- **Browser shards are split differently (#879).** To repeat one locally: `node scripts/browser-shard.mjs 2/4` (not `pnpm test:browser --shard=2/4`, which picks other tests). In CI a trace is recorded only on the retry, so a test that fails once and then passes has a trace of the passing try only; the first failure's screenshot and message are still kept.
