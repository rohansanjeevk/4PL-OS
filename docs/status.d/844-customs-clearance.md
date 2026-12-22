---
section: must-know
---
- #844 (Evolution builder): a third gated kind, `customs`. Use `GatedKind`, `GATED` and `gated(kind)` from `kernel/evolve.ts` instead of listing `'eta' | 'rule'`. `Dataset.customs` (`CustomsItem`), `scoreCustoms`, `SEED.customs`, `evo.active.customs`, `searchCustoms`, and `kernel/evocustoms.ts` (`customsStep`, `ClearIndex`, `customsFeatures`, `clearingNow`). Existing events carry the new kind; no new event type, no migration, and `HARNESS` stays 2 because the other kinds are scored as before. The groups in "What this version would change" (#840) cover customs; weak spots (#841) and shadow running (#843) do not cover customs yet.
