---
section: session-log
---
- **2026-12-22 · artifact session (builder)** – #833 live network flows on the lanes map and the trip map: `kernel/flows.ts`, `ui/FlowLayer.tsx` (deck.gl 9.4, WebGPU / WebGL2 / 2D canvas), `flowstest`, `mapflows.spec.ts`, `mapflowsgpu.spec.ts`, Network tour's lanes map step. New dependencies `@deck.gl/core`, `@deck.gl/layers`, `@deck.gl/mapbox` 9.4.2, `@luma.gl/webgpu` 9.4.2 (lazy chunk only; 9.4.3 was too new for the release-age policy). `localStorage['fourpl.flowsGpu'] = 'webgl2' | 'none'` forces a lower drawing tier for checking. No event, seam or `KernelApi` change. Not published.
