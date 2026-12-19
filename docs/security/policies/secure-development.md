**DRAFT – not adopted.** Owner to review, adopt and date.

# Secure development policy

| | |
|---|---|
| Owner | The founder |
| Applies to | Everyone who writes code for 4PL OS, including AI builder sessions (Claude Code, Codex) |
| Review | Every 12 months |

## 1. Rules that already hold (from `CLAUDE.md`)

- The event log is the source of truth; events are append-only and ids deterministic.
- Inputs come through seams; storage through the `Backend` interface; AI through `src/kernel/ai.ts`.
- Every AI feature has a rule-based fallback.
- A person approves anything that contacts a client, and spending above the admin-set limit (`src/kernel/ops.ts`).
- Code written by the model runs only in the sandbox and is promoted only by the frozen harness.
- Live and sandbox workspaces never mix; simulators run only in the sandbox.
- No invented facts for live shipments; simulated figures are labelled.
- Margin never appears in anything a client sees.
- The service-role key never reaches the browser, a build or the repository.

## 2. Security requirements for every change

1. **Enforce on the server.** A rule that protects data or money lives in a row-level security policy, a database
   function or an Edge Function. A browser check is for usability only.
2. **Allowlist, never denylist,** for anything that leaves the team: client copies, link views, feeds, channel
   posts, prompts.
3. **New table:** turn on row-level security in the same migration and write a policy per role. No table without
   policies unless only server code uses it, and say so in a comment.
4. **New security-definer function:** set `search_path = ''`, revoke execute from `public` and `anon`, then grant only
   to the roles that need it. Check the caller's role inside the function.
5. **New anon-callable function or link:** random token of at least 32 bytes, store only its hash, set an expiry,
   narrow it to one object, put the token after the `#`, return only allowlisted fields.
6. **Validate input** at the server: types, lengths, formats, allowed values. Reject rather than clip silently.
7. **No secrets in code, tests, fixtures or logs.** Use environment variables and the platform's secret store.
   Scrub keys from error messages (`server/ai/handler.ts` does this).
8. **Personal data:** collect only what the feature needs; never log prompts or tokens; ask before collecting
   location (the POD page does, `server/pod/`).
9. **Dependencies:** prefer well-maintained packages; add them through `pnpm` so the lockfile changes in the pull
   request; no scripts or binaries fetched at run time from unknown hosts (`pnpm check:bundle` checks outside hosts in
   the artifact).
10. **Tests:** a change to a policy or a link function adds or updates a test in `tests/backend/`; a fix for a security
    finding adds a regression test.

## 3. Review

- Each pull request description says whether it changes access, data leaving the team, secrets or a public endpoint.
  If it does, the owner reviews it before merge (see `change-management.md`, proposed addition).
- CodeQL, gitleaks and the dependency audit must pass once added (#487).
- Before the first paying customer, and then yearly: an outside penetration test of the hosted product.

## 4. AI builder sessions

AI sessions follow `CLAUDE.md`. In addition: they never handle production secrets, never apply migrations or deploy,
never weaken a policy or the sandbox gate to make a test pass, and say in the pull request when a change touches any
item in section 2.
