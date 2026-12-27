---
section: must-know
---
- #1388 (Apps and setup builder, cloud): three new event types in `kernel/apps/contract.ts`, family `automation`, admin only: `APP_VERSION_ADDED` {appId, versionId, def, starter?}, `APP_VERSION_USED` {appId, versionId}, `APP_REMOVED` {appId, versionId?}. They sit in `ADMIN_ONLY_AWAITING_DB`: **the database rule is a migration for the code session**, needed before apps may run in the live workspace (the projection ignores live ones until then). No `KernelApi` change: the screen writes through `k.record`.
- `kernel/sandbox.ts`: module code now keeps only the JavaScript language and a silent `console`. Timers, `performance`, `URL`, `TextEncoder`, `structuredClone`, `self`, `eval` and `Function` are gone. `runModule` takes an optional fifth argument, the most characters a run may send back. The module's code runs inside a function, so its top-level names no longer clash with the worker's.
