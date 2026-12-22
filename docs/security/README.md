# Security and certification evidence pack

This folder describes how 4PL OS protects data today, what is missing, and what it would take to reach
SOC 2 and ISO/IEC 27001. It is written for a one-person startup with a prototype that is not yet sold, so it is
honest about gaps rather than aspirational.

**Status of the product:** prototype, not commercial. The hosted standalone build (Cloudflare Pages plus Supabase)
serves one team. No outside auditor or penetration tester has reviewed it. An outside code review in
December 2026 found issues tracked under issue #487; `testing-2026-12.md` lists what was fixed and what
is still open. No SOC 2 or ISO 27001 audit has happened and no certification is claimed.

**Status of the policies:** every file under `policies/` and `dpdp/` is a draft. None has been adopted, signed or
reviewed by a lawyer.

## What is in it

| File | What it is for |
|---|---|
| `overview.md` | Security architecture: tenancy, roles, row-level security, the event log, keys, the AI proxy, links, backups, monitoring, sign-in |
| `data-map.md` | What data is stored where, by table and bucket, which processor holds it, retention and what leaves India |
| `subprocessors.md` | Every outside service, what it does, what it receives and where |
| `control-matrix.md` | SOC 2 criteria and ISO/IEC 27001:2022 Annex A mapped to what exists in the repo, with status and gaps |
| `security-questionnaire.md` | Ready answers to about 40 common customer security questions |
| `certification-roadmap.md` | SOC 2 Type I, then Type II, then ISO 27001: sequence, gap list, and who must do what |
| `pack.md` | **Generated** (`npx tsx scripts/gen-security-pack.ts`, from `src/kernel/securitypack.ts`): the one-document pack for a client's reviewer, with every event type, table and bucket, sub-processors, retention, AI and residency, draft DPDP terms and the certification plan with the control mapping. The admin screen (Sim & data → Security and privacy) downloads the same text. Refreshed in docs/publish commits, not feature pull requests, so it may lag the code between refreshes |
| `testing-2026-12.md` | What was tested in December 2026, what was fixed and what is still open |
| `policies/` | Draft policies: access control, incident response, vulnerability management, change management, secure development, backup and recovery, vendor management, data retention, acceptable use |
| `dpdp/` | Draft data processing agreement and privacy notice under India's Digital Personal Data Protection Act 2023 |

## How claims are made here

- Every control names the file in this repository that implements it. If a statement could not be checked in the
  repository, it says **unverified** or **to confirm**.
- A control that does not exist is listed as a gap, never described as if it did.
- Exploit detail is never written here. A weakness is named in one line with the issue that fixes it.
- Vendor security claims (encryption at rest, certifications) are the vendor's, not ours. Confirm them against the
  vendor's current trust or compliance page before quoting them to a customer.

## Keeping it current

The pack is only evidence if it matches the code. Update it in the same pull request as the change when you:

1. add an event type: map its family in its own kernel module's `…_FAMILY` map, beside its event union (a new
   module also joins the composition in `src/kernel/securitypack.ts`); the type check fails until you do. Do not
   regenerate `pack.md` in the feature pull request — it is refreshed in docs/publish commits
   (`npx tsx scripts/gen-security-pack.ts`), and `tests/logic/securitypacktest.ts` regenerates it in memory and
   checks its coverage. A new table or bucket is mapped in `src/kernel/securitypack.ts` (`TABLES`/`BUCKETS`) in
   the same pull request, or that test fails;
1. add a table, bucket, Edge Function or anon-callable database function (`data-map.md`, `overview.md`);
2. add or change an outside service, or start sending it new data (`subprocessors.md`, `data-map.md`);
3. change who may read, write or delete something (a new migration under `supabase/migrations`) (`overview.md`,
   `control-matrix.md`);
4. add or remove a CI check, scan or workflow (`control-matrix.md`, `policies/vulnerability-management.md`,
   `policies/change-management.md`);
5. close a gap listed in `control-matrix.md` or `certification-roadmap.md` (move it to "in place" and cite the file);
6. adopt a policy (replace "DRAFT – not adopted" with the date, version and owner's name).

A summary of the automated checks for the pack: `node scripts/security-summary.mjs` (also at the end of the Security
workflow's build job, in its job summary).

Review the whole pack at least once a quarter, and before answering any customer questionnaire. Record each review
in the table below.

| Date | Reviewed by | What changed |
|---|---|---|
| 2026-12-19 | Claude (code session), for the owner | First version, written for issue #487 |
| 2026-12-20 | Claude (artifact session), for the owner | Generated `pack.md`, AI off per client, the security check summary (`scripts/security-summary.mjs`), stale lines on headers and scans corrected |
| 2026-12-22 | Muse, for the owner | Refreshed against current code and migrations: enforced CSP and CI scans, Anthropic region/retention as read 2026-12-20, Open-Meteo weather flow, new tables and link pages, and which 22 Dec migrations are in the repo but not yet applied. Plans and drafts still marked as such |
