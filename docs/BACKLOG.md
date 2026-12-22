# Backlog: what gets built where

The dividing line: **if it runs entirely in the browser, it is built in the artifact session; if it needs
a server, a secret or a real external system, it is built in the code session.** The kernel is shared, so
either session may touch it, within the lanes below.

`docs/ROADMAP.md` is the longer argument for the production path (architecture, feeds, costs).

**The backlog itself is in GitHub Issues**, one issue per item, labelled by the session that builds it.
This file keeps only the rule for deciding where a new item belongs, and who owns which paths.

## Artifact track (label `artifact`)

Good for new apps and screens, engine logic, features that use the artifact's built-in Claude, and anything
that should be demonstrable from the artifact link the same day. As first filed: #1 client billing and
margin, #2 documents on the shipment, #3 client updates, #4 ask the OS, #5 smaller gaps, #6 run the AI
features against live Claude.

## Code track (label `code`)

Good for the backend, sign-in, real feeds, tests, deployment, and anything that must run with no browser
open. As first filed: #7 test suite and CI, #8 backend and sign-in, #9 Claude API proxy, #10 real feeds,
#11 always-on workers and deployment, #12 client and carrier portals.

## Lanes

| Paths | Owner | The other session may |
|---|---|---|
| `src/ui/**` (apps and screens) | artifact | make small fixes; say so in STATUS |
| `src/kernel/**` domain logic (rules, twin, radar, ops, audit, work…) | artifact | add providers and fix bugs; say so in STATUS |
| `server/**`, `src/kernel/providers/**` (new), infrastructure, deployment | code | read |
| `tests/**`, `.github/**`, build and tool configuration | code | add a test alongside a slice |
| `src/kernel/kernel.tsx`, `src/kernel/types.ts`, `src/ui/Shell.tsx`, `package.json` | shared | small, additive edits, pushed quickly; never a long-lived branch |
| `docs/BACKLOG.md`, `CLAUDE.md` | shared | always |
| `docs/changes/`, `docs/status.d/` | shared | one note file per pull request (#829); `docs/CHANGELOG.md` and `docs/STATUS.md` are folded in at publish time, never edited in a pull request |
