---
section: session-log
---
- #1545 (artifact session): `ui/NumberBox.tsx` is the box for a number with decimals, and `typedNumber()` in
  `kernel/typednumber.ts` reads one. Do not bind a text box to a number with `value={n}` and `Number(e.target.value)`: it
  loses the decimal point. No event, seam or `KernelApi` change.
