## The Ask page's map test no longer fails by the hour (#879)

- `askpage` read the corner of the map as sea. Around 05:40 UTC the demo's shipments frame the map so that the corner is
  land. The test now finds a point at sea first.
