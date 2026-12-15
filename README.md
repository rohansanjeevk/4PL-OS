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

## Test it

The same checks run in GitHub Actions on every pull request and every push to `main`
(`.github/workflows/ci.yml`). `main` requires all five to pass before a pull request merges.

```bash
pnpm typecheck                       # Type check
pnpm test                            # Unit tests: the asserting checks in tests/logic, under Vitest
pnpm build                           # Build
pnpm build:artifact && pnpm check:bundle   # Artifact bundle: bundle.html must be one self-contained file
pnpm exec playwright install chromium      # once
pnpm test:browser                    # Browser tests: tests/browser/*.spec.ts against bundle.html
```

- A unit test is a file in `tests/logic` that imports `ok` and `done` from `./_ok`; Vitest finds it by
  that import. The same file still runs as a script with `pnpm check <name>`.
- The other files in `tests/logic` are diagnostics that print; `tests/browser/smoke*.py` are older
  walk-throughs that print and take screenshots (`python3 tests/browser/smoke22.py`).
- `BUNDLE=path/to/bundle.html pnpm test:browser` tests another copy of the bundle.
- Playwright's Chromium needs macOS 14 or later, and the swc binary behind `pnpm build:artifact` needs a
  recent macOS too. On an older Mac, run the browser tests in Docker:

  ```bash
  docker run --rm -v "$PWD":/src:ro mcr.microsoft.com/playwright:v1.66.0-noble bash -c \
    'cp -r /src /work && cd /work && rm -rf node_modules && npm i -g pnpm@12.29.0 && \
     pnpm install --frozen-lockfile && pnpm build:artifact && pnpm check:bundle && pnpm test:browser'
  ```

## Preview deployments

Every pull request is deployed to Cloudflare Pages with its own link, posted on the pull request, and
`main` is deployed to a stable link (`.github/workflows/preview.yml`). A preview is the standalone build
(`pnpm build`) in "This browser only" mode, with a banner on every screen saying it is a preview. It is not
the published artifact. The links are recorded in `docs/STATUS.md`.

Setting it up, once, by the owner of the Cloudflare account:

1. In Cloudflare, under My Profile, then API Tokens, create a token with the permission
   Account, Cloudflare Pages, Edit.
2. Copy the account ID (Workers & Pages overview, right-hand column).
3. In GitHub, under the repository's Settings, then Secrets and variables, then Actions, add the secrets
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Optional: add a variable `CF_PAGES_PROJECT` to use a project name other than `4pl-os`.

The workflow creates the Pages project on its first run. Until the secrets exist, the job passes with a
notice saying it skipped. Pull requests from forks are not deployed. The job is not a required check, so a
problem at Cloudflare does not block merges.

Outside Claude the app runs in "This browser only" mode: data is kept in the browser's local storage and the
AI features use their rule-based fallbacks. See `docs/ARCHITECTURE.md` for what each environment supplies.

## Where things are

- `src/kernel/` – the engine: events, projections, rules, simulator, radar, twin, agents, carbon, evolution
- `src/ui/` – the apps on top
- `tests/logic/` – checks of the engine (unit tests and diagnostics); `tests/browser/` – Playwright tests and walk-throughs of the bundle
- `.github/workflows/ci.yml` – the checks that gate `main`
- GitHub Issues – the backlog, labelled `artifact` or `code`
- `docs/STATUS.md` – read first: what changed that others depend on; `docs/BACKLOG.md` – what gets built where
- `docs/` – architecture, spec, roadmap, changelog
- `CLAUDE.md` – instructions for Claude Code and Claude sessions working on this repo
