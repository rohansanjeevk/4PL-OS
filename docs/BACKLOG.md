# Backlog: what gets built where

The dividing line: **if it runs entirely in the browser, it is built in the artifact session; if it needs
a server, a secret or a real external system, it is built in the code session.** The kernel is shared, so
either session may touch it, within the lanes below.

`docs/ROADMAP.md` is the longer argument for the production path (architecture, feeds, costs). This file is
the working order. Claim an item in `docs/STATUS.md` before starting it.

## Artifact track (Claude in the browser)

Good for new apps and screens, engine logic, features that use the artifact's built-in Claude, and anything
that should be demonstrable from the public link the same day.

1. **Client billing and margin.** Sell-side rate cards, client invoices, margin per shipment, client and
   lane. Events and projections beside `kernel/audit.ts`; a tab in Audit and a section in Analytics.
2. **Documents on the shipment.** Attach bills of lading, air waybills, invoices and packing lists; AI
   extraction with checks against the booking (weights, consignee, HS codes, incoterm).
3. **Client updates.** A read-only tracking view per client; drafted delay notices and a weekly summary
   for a person to approve.
4. **Ask the OS.** Plain-language questions answered from the event log, with links to the evidence.
5. **Smaller gaps.** SLA editor, saved filters, playbooks per exception type, places added by the team on
   the globe without a reload, probable-arrival range on the shipment panel.
6. **Run the AI features against live Claude** in the artifact (ops room, Evolution) and fix what that shows.

## Code track (Claude Code)

Good for the backend, sign-in, real feeds, tests, deployment, and anything that must run with no browser open.

1. **Test suite and CI.** Turn `tests/logic` and `tests/browser` into asserting suites (Vitest, Playwright
   Test). GitHub Actions on every push: type check, tests, `pnpm build`, and `pnpm build:artifact` with a
   check that the result is one self-contained HTML file. First, because it is what stops either session
   breaking the other.
2. **Backend and sign-in.** A real event store behind the `Backend` interface in `kernel/store.ts`
   (the roadmap recommends Supabase / Postgres), with sign-in and roles enforced on the server. Real client
   data waits for this.
3. **Claude API proxy** behind `kernel/ai.ts`, server-side, with keys, budgets and a log.
4. **Real feeds** behind `kernel/sources.ts` and the milestone events: carrier tracking, email ingestion,
   a visibility provider, then the India rails in the roadmap.
5. **Always-on workers** for the radar, the ops agents and Evolution; then deployment and monitoring.
6. **Client and carrier portals** as signed-in routes.

## Lanes

| Paths | Owner | The other session may |
|---|---|---|
| `src/ui/**` (apps and screens) | artifact | make small fixes; say so in STATUS |
| `src/kernel/**` domain logic (rules, twin, radar, ops, audit, work…) | artifact | add providers and fix bugs; say so in STATUS |
| `server/**`, `src/kernel/providers/**` (new), infrastructure, deployment | code | read |
| `tests/**`, `.github/**`, build and tool configuration | code | add a test alongside a slice |
| `src/kernel/kernel.tsx`, `src/kernel/types.ts`, `src/ui/Shell.tsx`, `package.json` | shared | small, additive edits, pushed quickly; never a long-lived branch |
| `docs/STATUS.md`, `docs/BACKLOG.md`, `docs/CHANGELOG.md`, `CLAUDE.md` | shared | always |
