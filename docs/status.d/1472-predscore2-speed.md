---
section: session-log
---
- Prediction quality round two (#1472): browser remeasure was 4,145–5,083 ms at 10,000 after the day-label cache; offline profiling (seed 1472) put the adaptive conformal walk at about 2,188 ms of about 3,086 ms kernel time, filtering and sorting a 400-error pool per replayed error. `kernel/conformal.ts` now keeps each mode's window sorted as it slides (walk under 100 ms offline), `oneLog`/`scoreClaims`/scorecard in `kernel/predscore.ts` no longer resort or rescan an ordered log, and cases are indexed by invoice. Claims, scorecard, carrier/OS/calibration errors, adaptive bands/levels/tallies and held-out coverage hash identical to before (`scale1472predtest`, `conformaltest`).
