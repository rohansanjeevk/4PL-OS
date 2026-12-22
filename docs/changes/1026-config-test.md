## Test the learned settings bounds (#1026)

`src/kernel/config.ts` had no direct test in `tests/logic`. The new `configtest` covers the
default config, `clampRules`/`clampEta`/`clampWeights` keeping every learned value inside its
hard bounds, and `withConfig` restoring the previous config even when a backtest throws.
No behaviour change.
