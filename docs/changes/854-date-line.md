## The sea is sea on every flat map (#854)

Land that crosses the date line (Russia, Fiji, Antarctica) was stored as rings that jump from 180° to −180°, which the
map drew as edges right round the world: the North Atlantic was filled as land, with straight lines across the map.
`closeDateLine` (`kernel/basemapdata.ts`) carries such a ring on past 180° and closes Antarctica along the pole, for all
three basemap scales. Test: `maplabelstest`.
