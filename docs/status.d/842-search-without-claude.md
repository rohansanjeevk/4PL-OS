---
section: must-know
---
- #842 (Evolution builder): `kernel/evosearch.ts` (`searchEta`, `searchRule`), `ModuleDef.author` gains `'search'` (check any `author === 'claude'` you add), and `useEvolution().improve(kind, auto, by)` takes `'claude' | 'search'`; a Claude round falls back to the search on `AiError`. No event type, `KernelApi` member or migration.
