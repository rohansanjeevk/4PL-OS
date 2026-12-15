# Changelog

Newest first. Detail for each slice is in the technical spec's "built as" sections.

## 0.2.0 – slice 11: live workspace and My work (2026-12-15)

Published artifact version: `1797331025-6b3d`.

- Live and Sandbox workspaces in one store, kept apart by a stamp on every event; switch in the top bar
- First-run setup for Live; master data (clients, carriers, places) added by the team, as events
- New shipment: register booked freight by hand with real references; add or correct references later
- My work: personal queue, team queue with Take it, decisions waiting, watched shipments, shift handover
- Exception clocks no longer start before a shipment was registered
- Simulator, sample generators and the simulated network are off in Live
- `worktest`: first asserting test (27 checks); `smoke16` browser walk-through of Live and My work

## 0.1.0 – first export to GitHub (2026-12-15)

Published artifact version at export: `1797325706-a4bc`.

- Slice 10: guided demo (ten captioned steps driving the real apps); local store now notifies once per burst
- Slice 9: carbon accounting (ISO 14083 / GLEC structure), carbon price in carrier ranking
- Slice 8: ops room – twin-priced mitigation levers, five agents, human approval, autonomy limits
- Slice 7: digital twin – learned step distributions, 400 Monte Carlo futures, calibration; data-source seams
- Slice 6: 3D globe and disruption radar over a simulated network panel
- Slice 5: Evolution engine – self-written modules, sandbox, frozen harness, rollback; simulated training worlds
- Slices 0–4: event-sourced kernel and control tower, intake (documents, email, spreadsheets), orders and
  tendering, freight audit and pay, analytics and client report packs
