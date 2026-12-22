---
section: must-know
---
- #281 (cloud builder), sandbox part: new seam `sources.practiceRobots` (`live: false`, `read(ws, name, text)` and
  `sample(ws)`, both async, loading `kernel/robotreplay.ts` on demand; both throw outside the sandbox) and
  `replaySim(spec, recording)` in `kernel/flowsim.ts` (still the only importer of openflow3d). **Code session:** a
  live VDA 5050 provider (MQTT or WebSocket, credentials as server secrets) can feed the same `LiveFleet` from the
  live workspace; `readRecording()`'s checks are reusable for recorded logs used to calibrate the model. No event or
  `KernelApi` change.
