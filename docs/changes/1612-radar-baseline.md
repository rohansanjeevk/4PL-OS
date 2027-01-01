## The radar baseline no longer holds the page at 10,000 shipments (#1612)

The baseline spread worked out the same sorted median once for every residual, so its cost grew with the square of the list and the two-minute radar pass blocked the page for seconds. The centre is now worked out once (`robustSd` in `kernel/radar.ts`), and party groups are built by pushing instead of copying. Every figure is identical by construction, proved against the old formula on seeded residuals in `radarbaselinetest`.
