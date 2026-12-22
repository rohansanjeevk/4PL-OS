## Recorded robot messages replayed in the 3D warehouse (#281, sandbox part)

Network → Warehouse twin → Automated (3D) has a Recorded robots panel. It replays VDA 5050 `state` messages, either
a file a team exported from its robots (one JSON message a line, a JSON list, or an MQTT dump with topic and
payload) or a made-up sample of four robots over ten minutes. Each message moves its robot in the 3D view at the
second it was recorded, through openflow3d's own VDA 5050 reader. Messages without a serial number, a timestamp or a
usable position, and repeated header ids, are left out and counted with the reason. Sandbox only, through
`sources.practiceRobots` (loaded on demand): a recording is past data, so it writes nothing and never reaches the live
workspace. The live broker stays with the code session.
