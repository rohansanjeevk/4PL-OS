# 4PL OS

A working prototype of an operating system for fourth-party logistics that runs in the browser.
Everything is built on an append-only event log; every screen is a projection of it.

**Status: prototype on simulated data.** Shipments, network traffic, disruptions, carrier performance and
emission intensities all come from a seeded simulator. Carrier names are real company names used as labels;
nothing here describes their actual performance.

## What is in it

| Area | What it does |
|---|---|
| Control tower, shipments, exceptions | Ocean, air, road and warehouse shipments, DCSA / IATA-mapped milestones, SLA clocks, escalation |
| Globe | Every shipment on its sea lane or air arc in 3D, with delay building at ports |
| Disruption radar | Finds port congestion, customs outages, rolled sailings and slipping carriers from network signals |
| Digital twin | Learns delay behaviour from the log, runs 400 Monte Carlo futures per what-if scenario |
| Ops room | Five AI agents build a costed mitigation plan; a person approves it |
| Carbon | CO2e per shipment and leg on the ISO 14083 / GLEC structure |
| Evolution | The system rewrites its own ETA predictor and warning rule, tests candidates in a sandbox, promotes winners, rolls back regressions |
| Intake, orders, audit, analytics | AI document intake, tendering, freight audit, client report packs |
| Guided demo | A ten-step walk through the whole arc |

## Run it

```bash
pnpm install
pnpm dev              # local development (Vite)
pnpm typecheck
pnpm build            # standard production build into dist/
pnpm build:artifact   # single-file bundle.html, the form published as a Claude artifact
pnpm check            # list the headless checks; `pnpm check co2test` runs one
```

Outside Claude the app runs in "This browser only" mode: data is kept in the browser's local storage and the
AI features use their rule-based fallbacks. See `docs/ARCHITECTURE.md` for what each environment supplies.

## Where things are

- `src/kernel/` – the engine: events, projections, rules, simulator, radar, twin, agents, carbon, evolution
- `src/ui/` – the apps on top
- `tests/logic/` – headless checks of the engine; `tests/browser/` – Playwright walk-throughs of the bundle
- GitHub Issues – the backlog, labelled `artifact` or `code`
- `docs/STATUS.md` – read first: what changed that others depend on; `docs/BACKLOG.md` – what gets built where
- `docs/` – architecture, spec, roadmap, changelog
- `CLAUDE.md` – instructions for Claude Code and Claude sessions working on this repo
