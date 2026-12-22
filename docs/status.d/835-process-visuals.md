---
section: must-know
---
- #835 (artifact session builder): no new event type, seam or `KernelApi` member. `HeadlineFigure` (kernel/exechome.ts) gains optional `num` and `change.delta`. New pure modules `kernel/processflow.ts`, `kernel/execpulse.ts`, `kernel/controlroom.ts`; the hub's facts are built once in `ui/useProcessFacts.ts` (Processes, Executive home, control room). The control room opens with `openControlRoom()` from `ui/controlroomOpen.ts` (a window event the Shell listens for; lazy `ControlRoom` in screens.tsx). Drawings can be forced to 2D or WebGL with `?drawing=2d|webgl` or localStorage `4pl.drawing`.
