## Asserting properties test beside the console-log diagnostics (#1110)

The aud, co2, intake, ord, sim, world, ops and radar diagnostic scripts only print figures and are not run by Vitest. A new asserting test beside them runs the same scenarios at a fixed time and small scale, checking stable properties only: ranges, orderings, determinism and totals that must reconcile. The diagnostic scripts are untouched, as are the lever and evo diagnostics. Test and note files only; no behaviour change.
