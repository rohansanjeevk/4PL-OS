---
section: must-know
---
- #908 (Evolution builder): `projectEvolve(events, workspace)` takes the workspace, and in Live it ignores a promotion of an ETA or rule module without proof on real history (`provenReal`) and an automatic rollback or watch written outside Live. Leaving the workspace out gives the sandbox view. New: `EvolveState.workspace`, `ModuleState.real`, `goesBackTo`, `needReal`, `useEvolution().testReal`, optional `bench` on `MODULE_EVALUATED`, `workspace` on a live `Dataset`. `awaiting(evo)` in Live counts only versions that may run there. No new event type or migration.
