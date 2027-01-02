## Prediction keeping stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported the prediction-keeping helpers from `kernel/predkeep.ts`, although the kernel only reads them in the effect that writes each prediction and first invoice judgement once the page is ready. That effect now loads `predkeep.ts` on demand, so it arrives after first paint instead of downloading with `/?try`. No figure, event or timing rule changes: the time is still taken when the effect starts, before anything loads, deterministic ids still make a repeat harmless, and a stale effect writes nothing.
