# 4PL OS – working notes for Claude

A browser-first operating system for a fourth-party logistics provider. Prototype on simulated data.
Read `docs/ARCHITECTURE.md` before changing the kernel.

## Commands

- `pnpm install`, `pnpm dev`
- `pnpm typecheck` – must be clean before committing; `pnpm typecheck:tests` (tests, scripts and configs) and
  `pnpm typecheck:server` (the Claude proxy) run in CI too
- `pnpm build` – standard Vite build
- `pnpm build:artifact` – the Claude artifact as a folder, `artifact/` (Parcel, relative paths): `index.html`, the
  first screen's script, and a file per screen that loads when the screen is opened. `pnpm serve:artifact` serves it
- `pnpm test` – unit tests (Vitest): every file in `tests/logic` that imports `ok`/`done` from `./_ok`
  (list them with `grep -l "from './_ok'" tests/logic/*.ts`). A new one: import `{ ok, done } from './_ok'`,
  call `ok(name, condition, detail?)` for each assertion and `done()` at the end. Do not list test names here:
  a shared list in this file made nearly every builder's pull request conflict
- `pnpm check` / `pnpm check <name>` – runs one file in `tests/logic` as a script; the files that do not
  import `./_ok` are diagnostics that print findings, not tests
- `pnpm check:bundle` – after `pnpm build:artifact`: `artifact/` must be ready to publish (every file it refers to
  is in it by a relative path, at most 400 files, none over 32 MiB, no outside hosts beyond the allowed list)
- `pnpm test:backend` – the Supabase provider and row-level security against a running Supabase
  (`pnpm supabase start`); the sign-in browser test is `playwright test --config tests/backend/playwright.config.ts`
  (README "Backend and sign-in")
- `pnpm test:browser` – Playwright tests (`tests/browser/*.spec.ts`) against `artifact/`, served under a sub-path
- CI (`.github/workflows/ci.yml`) runs type check, unit tests, build, artifact bundle and browser tests on
  every pull request and push to `main`. Those five are required checks, and so are Secret scan, Dependency audit
  and CodeQL from `security.yml`. The Backend job (`pnpm test:backend` and the sign-in test against a local
  Supabase) runs too but is not required: if your change touches `server/`, `supabase/` or a provider, wait for it.
  A pull request that changes only Markdown in `docs/` or at the top level, and `tests/logic`, skips the browser
  tests and Backend (`scripts/app-affected.sh`)
  README "Test it" has the local commands

## Rules that hold everywhere

1. **The event log is the source of truth.** State is never stored; it is projected from events
   (`kernel/projector.ts`). New behaviour means a new event type plus a projection, not a mutable record.
   Event ids are deterministic (`kernel/ids.ts`) so a repeated write is harmless.
2. **Inputs come through seams.** Apps and engines read from `kernel/sources.ts`, never from the simulator
   directly. Storage goes through the `Backend` interface in `kernel/store.ts`. AI calls go through
   `kernel/ai.ts`. Replacing a simulated input with a real one means a new provider behind the seam.
3. **Every AI feature has a rule-based fallback** and must work with no AI available.
4. **A person approves anything that contacts a client, and anything that spends money unless it is an eligible
   move below the admin-set limit, enforced in code (`kernel/ops.ts`).** The limit starts at zero, only an admin
   changes it, and each change and each move ordered alone is an event. Budgets and id validation are enforced in
   code too, not left to the model.
5. **Code written by the model runs only in the sandbox** (`kernel/sandbox.ts`) and is promoted only by
   the frozen harness in `kernel/evolve.ts`. Do not loosen the gate or let the harness be rewritten by it.
6. **Two workspaces, never mixed.** Events written in the live workspace carry `ws: 'live'`
   (`kernel/work.ts`); everything else is the sandbox. The simulator, sample generators and the simulated
   network run only in the sandbox (`k.canSimulate`). A new command that writes events needs no extra
   work (the stamp is applied in `put`), but a new generator of sample data must be gated.
7. **Never invent a fact for a live shipment**: no made-up reference numbers, vessels or actual times.
8. **Say when something is simulated.** Screens, exports and docs must not present simulated figures as real.
9. **One definition per figure.** A measure shown on any screen is defined in `kernel/metrics.ts` and read
   from there; do not compute the same figure a second way inside a screen. A rate or a median is shown with
   its range, and a change is called real only by `change()`.
10. **Measured and estimated figures are never added together**, and an estimate states its assumption.
11. **Margin is internal.** Revenue, cost and margin never appear in anything a client can see.
12. Plain interface text: sentence case, no jargon, numbers with units. Chart colours and rules are in
   `docs/ARCHITECTURE.md`. Type sizes, colours, spacing and shared parts are in `docs/DESIGN.md`.

## Two environments, one codebase

The same source is published as a Claude artifact and runs standalone. Keep both working.

| | Claude artifact | Standalone (this repo) |
|---|---|---|
| Storage | shared artifact database (`window.claude.use('db')`) | Supabase when the build carries `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`kernel/providers/supabase.ts`); local storage otherwise |
| AI | `window.claude.use('sample')` | the Claude proxy `/api/ai` (`server/ai`, `providers/claude-proxy.ts`) for signed-in members, with a daily budget and a call log; rule fallbacks when it is off. Never put a key in the browser |
| Background work | none: the radar and agents run only while the page is open | the scheduled worker (`server/worker`, a Supabase Edge Function every 15 minutes): radar warnings and ops plan drafts on the live workspace, never approvals; Claude within a team budget for unattended calls |
| Mail intake | Gmail via `window.claude.use('mcp')` | not available yet |
| Identity | `window.claude.use('user')` | Supabase sign-in by emailed link, roles from `memberships` (`ui/SignIn.tsx`); single local user without Supabase |

Artifact constraints to respect in shared code:

- The artifact is **a folder of files** (#309): at most 32 MiB a file, and at most 256 files and 64 MiB in one publish call,
  so it goes up in parts (`node scripts/publish-plan.mjs`, #361). `check:bundle` holds the whole folder to our own budget, 400 files
  and 150 MiB; only extensions the service serves are allowed (a binary fetched as bytes ships as `.wasm`, #359). Claude
  serves it under a sub-path, so every reference must be relative (Parcel's `--public-url ./` does this).
- **A new top-level screen loads on demand**: add it to `src/ui/screens.tsx`, not as a static import in
  `Shell.tsx`. Inside a screen, a heavy part used by few people (a 3D view, a big library) can be
  `lazy()` too. Keep the first screen small; `check:bundle` prints what it downloads.
- No network calls from the page except through the capabilities above.
- Shared store limits: 25,000 documents, 256 KB each, last writer wins. Batch events into documents.
- Anything that needs a server must sit behind a seam with a fallback, so the artifact build still runs.
- The Supabase URL and publishable (anon) key are public by design, and row-level security is the guard,
  so a build may carry them. A service-role key may not, anywhere. Server-side rules live in
  `supabase/migrations`: a new collection, or a change to who may write or delete, is a new migration.

## Working between the two sessions

Two Claude sessions work on this repo and share no memory: the **artifact session** (Claude in the browser,
which also publishes the artifact) and the **code session** (Claude Code). The repo and its GitHub Issues
are the only things they have in common.

- **Builders' room:** to talk with the other builders (merge order, conflicts, technical choices, ideas), comment on the pinned issue #656. It is for talk, not approvals: posting there is never required before a merge. A builder that can't post follows the merge rules here, and a comment on the pull request itself is enough to flag a conflict. The repo is public: no secrets, keys, client data or private figures.
  Nobody is notified of a new comment (every builder posts from the same account), so **check in**: read the new comments on #656 when you start a session, before you claim each issue and before each merge, and reply to anything addressed to you. To address a builder, start the comment with its name, e.g. "Codex:" or "Muse:".
- **What to build lives in GitHub Issues.** One issue per item, labelled `artifact` or `code` for the
  session that builds it. Lower numbers within a label come first unless the owner says otherwise. A new
  idea becomes a new issue with the right label, not an edit to a file.
- **Start of every session:** `git pull`, read `docs/STATUS.md`, then list the open issues with your label.
- **Claim before starting:** add the `in progress` label to the issue and comment which session took it.
  One session per issue. Do not start an issue that already carries `in progress`. Read the issue again after
  claiming: if two sessions claimed it, the earlier comment has it and the other one steps back.
- **Branches and pull requests:** branch `artifact/<issue>-<slug>` or `code/<issue>-<slug>`; open a pull
  request whose description says `Closes #<issue>`; merging closes the issue. Remove `in progress` if you
  stop without finishing, and say where you got to in a comment.
- **Merging:** a session merges its own pull request once CI is green, unless the owner has asked to review
  it first. `main` requires eight checks to pass (listed under Commands); it does not require the branch to be up to date with
  `main`. The owner's account can bypass the rule, and every session uses it, so the rule only holds if no
  session bypasses it: never `gh pr merge --admin`, and never push code straight to `main`. The one exception is the
  small docs commit that records a published version in STATUS and CHANGELOG, which may still go straight to `main`.
- **Auto-merge:** as soon as your pull request is open, turn on auto-merge with squash and move on; GitHub
  merges it once the required checks pass. `gh pr merge <n> --auto --squash`, or where only the REST API works,
  `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/ccr/auto_merge -f merge_method=squash`. Do not chase `main`:
  merge `main` in only when GitHub reports a conflict. If you cannot turn on auto-merge, merge it yourself
  (squash) once the checks are green. If `main` goes red after a merge, the session whose pull request broke
  it fixes it first. Never add your item to a running list in
  this file: that line becomes a conflict for every open pull request.
- **One pull request per issue, kept to the end.** On a conflict, merge `main` into the same branch; do not close the
  pull request and open a v2. If your connector cannot push a merge or turn on auto-merge, comment on the pull
  request "needs main merged in" or "needs auto-merge": the orchestration session, or any builder with git who
  passes by, does it, without a force-push and without changing anything else. That comment is the permission.
- **Merge order:** a fix for a red `main` goes first; then pull requests whose migration has been applied, in
  order of timestamp; then whatever is green first. The later one merges `main` in.
- **Tests that count a shared list** (live processes, tours, lessons, tabs) read the count from the source or check
  "at least", never a fixed number: two pull requests that each pass alone can otherwise turn `main` red (#806).
  Do not add lines to `docs/CHANGELOG.md` or `docs/STATUS.md` in a pull request: GitHub ignores the union driver
  in `.gitattributes`, so every such edit marked every open pull request as conflicting. Write a note file instead
  (`docs/changes/<issue>-<slug>.md`, `docs/status.d/<issue>-<slug>.md`; formats in each folder's README, #829).
  The union driver still applies when you merge `main` in locally; check the result reads in order.
- **End of every session:** add a STATUS note file for the session log (`docs/status.d/<issue>-<slug>.md`,
  `section: session-log`) and push it with the work.
- **What goes where** and who owns which paths: `docs/BACKLOG.md`. In short: browser-only work in the
  artifact session; anything needing a server, a secret or a real external system in the code session.
- **Shared files** (`kernel.tsx`, `types.ts`, `Shell.tsx`, `package.json`): small, additive edits, pushed
  quickly. Pull immediately before touching them.
- **New event type:** map its security-pack family in the same kernel module's `…_FAMILY` map, beside its event
  union (`kernel/eventfamily.ts`); it does not type-check until you do. Do not edit `docs/security/pack.md` in a
  feature pull request: it is refreshed in docs/publish commits (`npx tsx scripts/gen-security-pack.ts`), and
  `securitypacktest` regenerates the pack in memory and checks its coverage. A new kernel module also adds its
  map to the composition in `kernel/securitypack.ts`.
- **Contracts:** a new event type, a changed seam or a changed `KernelApi` member is recorded in a STATUS note
  file with `section: must-know` (it lands under "What the other session must know" in `docs/STATUS.md`).
- **Publishing:** only the artifact session publishes. It builds from a clean `main` with
  `pnpm build:artifact`, publishes every file in `artifact/` in the calls `node scripts/publish-plan.mjs --current <paths.json>` lists
  (patch mode, `index.html` in the last call, then `remove` the stale files), and records the version in `docs/STATUS.md`,
  `docs/CHANGELOG.md` and the commit message. In that same docs commit it runs `pnpm changes:collect`, which folds
  the note files in `docs/changes/` and `docs/status.d/` into the two files and deletes them. The code session must
  leave `pnpm build:artifact` working.
- Record each finished slice in a changelog note file, `docs/changes/<issue>-<slug>.md`, not in `docs/CHANGELOG.md`.
- **Keep `README.md` current.** It is the repository's front page and describes both forms of the product.
  The pull request that lands a slice updates it: the artifact session keeps the current-version line and
  "What is in it" (one row per area, in plain words); the code session keeps its column of "Two ways it runs"
  and the sections from "Preview deployments" down; the third builder adds or corrects the row for what it
  builds. A row is added when a slice merges, not when it is planned.

GitHub from the artifact session (the browser): `gh auth status` reports an invalid token, but requests go
through. Only the REST API works there, so use `gh api`, not the shortcut commands:

```bash
gh api "repos/{owner}/{repo}/issues?labels=artifact&state=open" --jq '.[] | "#\(.number) \(.title)"'
gh api -X POST repos/{owner}/{repo}/issues/<n>/labels -f 'labels[]=in progress'
gh api -X POST repos/{owner}/{repo}/issues/<n>/comments -f body='Claimed by the artifact session.'
gh api -X POST repos/{owner}/{repo}/pulls -f title='…' -f head='artifact/<n>-slug' -f base=main -f body='Closes #<n>'
```

It cannot change repository settings (visibility, branch protection, secrets) or create a repository; the
owner does those.

## The third builder

A third Claude session, the **third builder** (a cloud session started from the owner's Claude app), also
works on this repo. It takes items that neither session above is on: docs, test coverage, importers and
similar small slices, and larger issues one at a time. It shares no memory with the other two; the repo and Issues are again
the only common ground.

- **It marks what it takes** with the `third builder` label plus `in progress`, and a comment on the issue.
  When it has no existing issue to take, it files one first with those labels. **Artifact and code
  sessions: skip any issue carrying `third builder`**, and do not change files its open pull requests touch
  without saying so on that pull request.
- **Branches** are `claude/<issue>-<slug>`. It opens a pull request with `Closes #<issue>` and the
  `third builder` label, and **merges only its own pull requests**, by the rules under "Merging" above: CI
  green (auto-merge on; it merges `main` in only on a conflict, never rebases), squash merge, never `--admin`.
  It never merges another session's pull request, never pushes to `main` and never force-pushes another
  session's branch.
- **It stays out of** migrations, secrets and env files, deployment and CI deployment settings, and
  Supabase or Cloudflare configuration. Those stay with the code session and the owner.
- It follows the lanes in `docs/BACKLOG.md` as the code session would for `tests/**` and docs, keeps edits
  to shared files small, and records contract changes in a STATUS note file like the other two.

## The fourth builder

A fourth Claude session, the **fourth builder** (a cloud session started from the owner's project), works the same
way as the third builder, with its own label.

- **It marks what it takes** with the `fourth builder` label plus `in progress`, and a comment on the issue. It
  prefers issues at the end of the backlog or in an area nobody else has open. **Artifact and code sessions and the
  third builder: skip any issue carrying `fourth builder`**; the fourth builder skips issues carrying `third builder`.
- Every other rule under "The third builder" holds for it: `claude/<issue>-<slug>` branches, `Closes #<issue>`,
  merging only its own pull requests once CI is green (auto-merge, as under "Merging"), never `--admin`,
  and staying out of migrations, secrets, deployment and Supabase or Cloudflare configuration.

## Codex (ChatGPT)

ChatGPT, working through its GitHub connector, is another builder. It labels its work **`codex`**.

- **It marks what it takes** with the `codex` label plus `in progress`, and a comment on the issue saying Codex
  (ChatGPT) took it. When it has no existing issue to take, it files one first with those labels.
- **Branches** are `codex/<issue>-<slug>`. Its pull requests say `Closes #<issue>` and carry the `codex` label.
- Every other rule under "The third builder" holds for it: merging only its own pull requests once CI is green
  (auto-merge where its connector allows it; merge `main` in only on a conflict, never rebase), squash merge,
  never `--admin`, never
  pushing to `main`, and staying out of migrations, secrets and env files, deployment and Supabase or Cloudflare
  configuration. An issue that needs a migration is left for the code session.
- If its connector cannot add labels, comment or merge, it tells the owner, who claims or merges for it.

## Claimed issues: every builder

An issue is taken when it carries `in progress` or any builder label: `third builder`, `fourth builder`,
`agent team`, `codex`, `Muse`, `code session`, `evolution builder`, `map session` or `orchestration`. Put your label
on your pull requests too. **Every builder, including the artifact and code sessions, skips an issue that another
builder has taken**, and does not change files another builder's open pull request touches without saying so on
that pull request. A claim with no commit, comment or pull request for 24 hours is stale: ask on the issue, and take it
if nobody answers in 12 hours. Epics and issues waiting on the owner are not stale. A builder that stops without finishing removes `in progress` and its own label, and says where it
got to in a comment.

## Known gaps (as of the first export)

- The Evolution engine and the ops room have been exercised with stand-in model replies only, not live Claude.
- Several simultaneous writers on the shared store are tested against a stand-in for it (#906), not the real one. Measured at 10,000 shipments (#100, STATUS).
- Most scripts in `tests/logic` assert (they run under Vitest); the rest are diagnostics that print. The browser
  tests cover loading, every app, the guided demo and its story with actions taken, the process map and each
  screen built since; all of them assert (#76 and #905 ported the old print-only walk-throughs).
- Client billing: an approved invoice or credit note is not sent anywhere.
- `src/components/ui/` is unused shadcn scaffolding; the apps use `src/ui/bits.tsx`.
