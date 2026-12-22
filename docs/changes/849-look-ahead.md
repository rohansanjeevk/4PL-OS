## Lane measures and a look ahead on the live map (#849, part of #845)

Network → Map can colour its lanes by the globe's measures (delay, on time, exceptions, cost, emissions) over the last 90
days, with a worst-first list that opens each lane's shipments. Cost follows the globe's rule for who sees it. A slider
moves the map up to seven days ahead: shipments are placed where their milestones and today's delay expect them, and
every figure is marked as expected. Weather warnings are drawn only on the days they hold. On a phone the map keeps a useful height and the screen scrolls. Tests: `livemaptest`, `livemap.spec`.
