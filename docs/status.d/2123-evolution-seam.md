---
section: must-know
---
- #2123 (Muse): the Evolution controller (`src/kernel/evolution.tsx`) no longer wraps the shell and
  must not be imported statically from anything the entry reaches, or it returns to the first screen —
  `tests/logic/firstscreentest.ts` fails if it does. Screens use `useEvolution` from
  `@/kernel/evolutioncontext` (it waits via Suspense and asks for the controller at once); the shell
  uses `useEvolutionLight` for the autonomous badge. Type-only imports from `@/kernel/evolution` are
  fine. `EvolutionProvider` is gone: the controller is `EvolutionController`, mounted by
  `EvolutionHost` beside the shell, registering its API with the light context.
