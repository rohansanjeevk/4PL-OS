---
section: session-log
---
- **2026-12-28 · artifact session, builder 3** – **The loading plan's look test (#1606).** It failed at times in CI because the view was still gliding when the picture was taken: the glide was counted in frames, so a slow machine took far longer. The glide now runs by the clock and is off with reduced motion, and the test compares where a 3D view is seen from. `data-view` on the canvas of every 3D scene in `viz3d` and `load3d` says so; use it in tests in place of comparing pictures.
