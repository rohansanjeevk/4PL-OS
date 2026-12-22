# Security testing, December 2026

What was tested for #487, what was fixed and what is still open. Open findings are described in general terms
until their fixes have shipped; the detail lives in the pull requests that fix them.

## Scope and method

- **Standard:** OWASP ASVS level 2 and the OWASP Top 10.
- **Method:** a code review of the browser app (`src/`, the link pages, `public/`), the server code (`server/`,
  `supabase/functions/`, `functions/api/ai.ts`) and the database rules (`supabase/migrations/`). No live testing
  against the hosted site or its data, and no load, brute-force or denial-of-service testing.
- **Not yet done:** testing against a running preview with synthetic data, AI prompt-injection runs with the free
  model workflow, and an outside penetration test.

## Fixed (pull request #522)

- Security scans in CI: secret scan (gitleaks), dependency audit, CodeQL and a check that no secret reaches the
  standalone build; Dependabot updates.
- Security headers on the standalone site (HSTS, nosniff, no framing, no referrer, a permissions policy) and a
  Content-Security-Policy that refuses inline scripts, eval and outside hosts. The policy shipped report-only first and is enforced since #737, after CI walked the app with it in Chromium.
- The pages no longer carry inline scripts.
- The sandbox for code written by the model refuses dynamic imports.
- The Claude proxy redacts keys from error messages.
- A dev dependency with two critical advisories was removed.

## Open

| Severity | Area | Status |
|---|---|---|
| High | Some permission checks need to be enforced in the database as well as in the app | Fixed: migration `20261219050000_access_rules.sql` |
| Medium | Team creation and invitation rules | Team creation fixed in the same migration |
| Medium | Server-side rules for the event log's compaction | Fixed in the same migration |
| Medium | Size limits on uploaded files processed by the scheduled worker | Fixed: bucket limit in the same migration, and the worker's own check (redeployed 2026-12-19) |
| Low | Redirects on outgoing channel posts, client webhooks to names that point inside, a constant-time secret comparison, CSV export escaping | Fixed in #737 (webhooks and worker at the next worker deploy) |
| Low | Request size limits before sign-in checks, expiry on long-lived keys, rate limits, sign-in flow type, the CSV sample in Orders | Planned |

## What the scans cover from now on

See `.github/workflows/security.yml`. The scans are not required checks yet; making them required is a setting
for the owner (see `certification-roadmap.md`).
