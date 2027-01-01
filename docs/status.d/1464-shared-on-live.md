---
section: must-know
---
- **The limit all agents share in live (#1464):** `SHARED_ON_LIVE` is on. New optional `Backend.guardsSharedLimit` (the
  Supabase provider sets it) and `KernelApi.sharedGuarded`. `sharedOn(workspace, guarded)` says whether the limit applies:
  always in the sandbox, in live only where the store guards it. `guardShared` takes `guarded` as a fifth argument. The
  artifact's live workspace keeps no shared limit. No amount is set anywhere: that is the owner's.
