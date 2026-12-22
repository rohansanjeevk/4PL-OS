## A site on the live map (#847, part of #845)

Pressing a site on Network → Map opens what waits there and what arrives in the next 48 hours, from the carrier's
estimate or the plan plus the delay known now. It also shows today's dock slots taken where docks are set up ("not
known" where they are not), and at ports, airports and road ends the delay the radar measures against that place's own
normal. Sites on a lane in use stay on the map with nothing waiting. On a phone, picking a group of
sites now zooms to them, and a marker out of view can no longer be reached by keyboard and push the others off their
places. Tests: `livemaptest`, `livemap.spec`.
