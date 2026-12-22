## Disruptions and weather on the live map (#848, part of #845)

Network → Map now rings the places where the radar flags a delay and draws the weather warnings that touch our lanes or
shipments. Both are listed above the shipments, measured delay and forecast weather apart and never added; picking one
shows the shipments heading in and when each is expected, with the way to the Radar. Warnings that touch nothing of ours
are counted, not drawn. Tests: `livemaptest`, `livemap.spec`.
