## Network → Map is a live map (#846, part of #845)

The sketch on Network → Map is now a map: every open shipment on the shared basemap, moving ones as dots (a GPS ping up
to 12 hours old on road legs, otherwise an estimate from milestones, on the line drawn), waiting ones counted at their
site. The headline's figures add up to every open shipment, with those not started or not yet reported delivered named.
Filters by state, client and mode narrow the map and the list together; a shipment opens beside the map with its journey
drawn, and a site lists what waits there. `kernel/livemap.ts` places and counts, `ui/LiveMap.tsx` draws. Without map
graphics (WebGL) the old sketch is shown. A Network tab whose file fails to load no longer blocks the next tab. Tests:
`livemaptest`, `livemap.spec`.
