---
section: session-log
---
- **2026-12-28 · artifact session, builder 3** – **Shapes for red and amber, the remaining places (#1556).** `ui/markshape.ts` now also holds `DOT_SHAPE` (classes that turn a small HTML dot into a triangle or a diamond) and `triangleSdf` (the triangle as a MapLibre image that takes any colour). On the live map an exception's circle in `live-ships` is drawn clear and kept for hover and click; the triangle is the `live-marks` layer above it, and the radar's is `live-ring-marks`. Left for later: `Detail.tsx` and `Journey.tsx` (the shipment scene) and `ProcessFlow.tsx` (the graphics engine, #1415). Tests: `tests/browser/moreshapes.spec.ts`, with the pixel reader shared in `tests/browser/_spots.ts`.
