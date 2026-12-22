---
section: must-know
---
- #843 (Evolution builder): two new event types, `SHADOW_PREDICTED` (at most 3 versions at once, 300 shipments each) and `LIVE_CHECKED`, both in the automation family and stamped by workspace, so Live and the sandbox keep separate records. `EvolveState.shadow`, `ModuleState.checks`, pure module `kernel/evoshadow.ts`, definitions `evoShadow` and `evoLiveCheck`. Later looks roll back only in Live, since versions are shared by both workspaces. The gate is unchanged: a shadow result informs the approver and decides nothing. No `KernelApi` member or migration.
