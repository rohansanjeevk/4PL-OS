---
section: must-know
---
- #1165 (artifact session): the app's entry imports `ui/SignInGate.tsx`, which loads `ui/SignIn.tsx`, `providers/supabase.ts`
  and the Supabase client only when the build carries a Supabase config. Code the first screen loads must not import
  `providers/supabase.ts` (types are fine): use `supabaseConfig()` from the new `providers/backendconfig.ts` to ask
  whether there is a backend. `tests/logic/firstscreentest.ts` checks this. No event, seam or `KernelApi` change.
