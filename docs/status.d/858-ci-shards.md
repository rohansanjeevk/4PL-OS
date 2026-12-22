---
section: must-know
---
- #858 (orchestration session): CI runs the browser tests as `Browser shard 1` to `4`. The required check is still
  `Browser tests`, a small job that fails unless every shard passed. To see why it failed, open the red shard; its
  report is the artifact `playwright-report-<shard>`. To repeat one locally: `pnpm test:browser --shard=2/4`.
