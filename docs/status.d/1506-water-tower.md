---
section: must-know
---
- #1506 (artifact session): the Tower's picture is `ui/TowerPicture.tsx`, which shows the arrivals river or a look's scene.
  A scene is a pure layout (`ui/viz/waterLayout.ts`) and a drawing of it (`ui/scenes/WaterTower.tsx`), so a drawing on the
  graphics engine (#1415) can take its place. `kernel/towerscene.ts` says which shipments have an open exception, by
  `slaDue` and `isBreached`. No event, seam or `KernelApi` change.
