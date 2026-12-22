---
section: must-know
---
- #552 (Codex, part): `sources.practiceEdi.sample(workspace, kind)` and `sources.practiceEdi.read(workspace, name, text, ships, now)` provide sandbox-only synthetic X12 214/IFTSTA examples and reuse `server/edi/ingest.ts` matching. Returned milestones are simulated sandbox events; unmatched reports remain review candidates, and the seam performs no writes or network calls. Live calls throw. No new event or KernelApi member. Partner transport and integrations remain on #552.
