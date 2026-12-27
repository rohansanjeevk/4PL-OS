---
section: must-know
---
- #1415 (artifact session): **one graphics engine** in `ui/engine/`: `levels.ts` (the levels and the rule on frame time),
  `engine.ts` (one clock, pausing, going down, starting again), `page.ts` (`engine()`, the page's own). A view gives
  `engine().stage({ host, make, ready, onLevel })` a painter per level, or null where that level does not start; call
  `redraw()` when its facts change. `ready` runs for every new painter, so it must give size, colours and data each time.
  `light` and `still` must work without a graphics card. Do not call `requestAnimationFrame` in a new picture. A WebGPU
  painter must give `finished()`, or a card that falls behind looks smooth. First user: `ProcessFlow.tsx` with
  `viz/particles.ts`. `createParticleView` is gone. `4pl.drawing` also takes `still`. No new library, event or seam.
  To check a real machine: `node scripts/graphics-check.mjs` writes one file to open in its browser, with what to look for.
