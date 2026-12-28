---
section: must-know
---
- #1506 (artifact session): `ui/scenes/load.tsx` puts a look's scene on a screen: `sceneFile` and `useScene` load it, and `OrElse`
  shows what the screen has without it when it fails. The shipment's scene is `ui/JourneyScene.tsx` above `Journey`, drawn from
  `viz/swellLayout.ts`, which reads `journey()` and `arrivalDots()`. No event, seam or `KernelApi` change.
