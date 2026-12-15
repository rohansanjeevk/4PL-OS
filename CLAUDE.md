# 4PL OS – working notes for Claude

A browser-first operating system for a fourth-party logistics provider. Prototype on simulated data.
Read `docs/ARCHITECTURE.md` before changing the kernel.

## Commands

- `pnpm install`, `pnpm dev`
- `pnpm typecheck` – must be clean before committing
- `pnpm build` – standard Vite build
- `pnpm build:artifact` – single-file `bundle.html` (Parcel + html-inline) for the Claude artifact
- `pnpm check` / `pnpm check <name>` – headless engine checks in `tests/logic` (they print findings; they are
  diagnostics, not a pass/fail suite)
- `pnpm check worktest` – asserting test of workspaces, hand-registered shipments and My work
- `python3 tests/browser/smoke6.py` – regression walk-through of the built bundle (needs Playwright for
  Python and a fresh `pnpm build:artifact`)

## Rules that hold everywhere

1. **The event log is the source of truth.** State is never stored; it is projected from events
   (`kernel/projector.ts`). New behaviour means a new event type plus a projection, not a mutable record.
   Event ids are deterministic (`kernel/ids.ts`) so a repeated write is harmless.
2. **Inputs come through seams.** Apps and engines read from `kernel/sources.ts`, never from the simulator
   directly. Storage goes through the `Backend` interface in `kernel/store.ts`. AI calls go through
   `kernel/ai.ts`. Replacing a simulated input with a real one means a new provider behind the seam.
3. **Every AI feature has a rule-based fallback** and must work with no AI available.
4. **A person approves anything that spends money or contacts a client.** Budgets and id validation are
   enforced in code, not left to the model (`kernel/ops.ts`).
5. **Code written by the model runs only in the sandbox** (`kernel/sandbox.ts`) and is promoted only by
   the frozen harness in `kernel/evolve.ts`. Do not loosen the gate or let the harness be rewritten by it.
6. **Two workspaces, never mixed.** Events written in the live workspace carry `ws: 'live'`
   (`kernel/work.ts`); everything else is the sandbox. The simulator, sample generators and the simulated
   network run only in the sandbox (`k.canSimulate`). A new command that writes events needs no extra
   work (the stamp is applied in `put`), but a new generator of sample data must be gated.
7. **Never invent a fact for a live shipment**: no made-up reference numbers, vessels or actual times.
8. **Say when something is simulated.** Screens, exports and docs must not present simulated figures as real.
9. Plain interface text: sentence case, no jargon, numbers with units. Chart colours and rules are in
   `docs/ARCHITECTURE.md`.

## Two environments, one codebase

The same source is published as a Claude artifact and runs standalone. Keep both working.

| | Claude artifact | Standalone (this repo) |
|---|---|---|
| Storage | shared artifact database (`window.claude.use('db')`) | local storage fallback, until a real backend is added |
| AI | `window.claude.use('sample')` | none yet: rule fallbacks. Add a server-side Claude API proxy; never put a key in the browser |
| Mail intake | Gmail via `window.claude.use('mcp')` | not available yet |
| Identity | `window.claude.use('user')` | single local user |

Artifact constraints to respect in shared code:

- The artifact is **one HTML file**. Dynamic `import()` chunks are not inlined, so import statically.
- No network calls from the page except through the capabilities above.
- Shared store limits: 25,000 documents, 256 KB each, last writer wins. Batch events into documents.
- Anything that needs a server must sit behind a seam with a fallback, so the artifact build still runs.

## Working between Claude (artifact) and Claude Code

- `main` is the source of truth. Pull before starting; commit and push before finishing.
- Work on a branch for anything larger than a small fix and merge through a pull request.
- A Claude session that publishes the artifact builds from a clean `main` with `pnpm build:artifact` and
  publishes `bundle.html`; note the published version in the commit message.
- Record each finished slice in `docs/CHANGELOG.md`.

## Known gaps (as of the first export)

- The Evolution engine and the ops room have been exercised with stand-in model replies only, not live Claude.
- Not tested with several simultaneous users on the shared store, or beyond a few hundred shipments.
- Most of `tests/` are scripts that print (`worktest` asserts); turning them into an asserting suite
  (Vitest + Playwright test) is open work.
- Live workspace: SLA values are not editable; places added by the team appear on the globe only after a
  reload; no client billing or margin yet; no saved filters.
- Role permissions exist but are not enforced action by action.
- `src/components/ui/` is unused shadcn scaffolding; the apps use `src/ui/bits.tsx`.
