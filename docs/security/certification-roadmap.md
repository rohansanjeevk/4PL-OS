# Certification roadmap

From prototype to SOC 2 Type I, SOC 2 Type II and ISO/IEC 27001:2022, for a one-person company. Rough sequence only;
no prices. Steps depend on decisions only the owner can make (marked **owner**).

## Which first

- **SOC 2 Type I** tests that controls are designed and in place on one date. It is the quickest report to show a
  customer.
- **SOC 2 Type II** tests that the same controls operated over a period (commonly 3 to 12 months). Most enterprise
  buyers ask for this.
- **ISO/IEC 27001** certifies a management system (scope, risk assessment, Statement of Applicability, internal audit,
  management review) and is common with European and Indian enterprise customers. Much of the SOC 2 work carries over.

Suggested order: fix #487 and the foundations, then SOC 2 Type I, then start the Type II observation window, then
ISO 27001 using the same evidence. If the first large customer asks specifically for ISO 27001, swap the last two.

## What is in place

From `control-matrix.md`:

- Row-level security per team and per client; client-safe allowlisted copy; roles; admin invitations; sign-up off.
- Append-only, hash-chained event log with an auditor's verifier (`tools/verify-log.mjs`).
- Secrets out of the browser and builds (`vite.config.ts`); hashed, expiring link tokens and machine keys.
- AI proxy with budget and call log; rule fallbacks; human approval rules in code.
- Pull requests with five required CI checks, plus security scans and an enforced-CSP browser walk (not required
  checks yet); database policy tests; migrations as code.
- 30-day change history with a tested restore.
- Uptime and health monitoring with incident issues.
- This evidence pack, draft policies, draft DPA and privacy notice.

## Gap list

### Fix before anything else

1. Finish #487: headers/CSP (enforced, #737) and CI scans (#522) are in; what remains is server-side enforcement
   of the AI-off setting and of newer admin-only event types (migrations), plus the owner/lawyer/auditor items
   listed on the issue. No audit or certification has started; this roadmap is a plan, not a claim.
2. MFA on every privileged account (GitHub, Cloudflare, Supabase, Anthropic, Google Cloud), confirmed with screenshots.
3. Make security scans and the Backend job required checks; add owner review for sensitive paths (CODEOWNERS).
4. A security contact mailbox and `SECURITY.md`.

### Foundations an auditor will look for

5. Adopt the policies (owner signs and dates them) and an information security policy statement.
6. A risk register with owners and treatment, reviewed quarterly.
7. An asset inventory (accounts, services, repositories, devices, data stores).
8. Evidence habits: a dated folder (outside the public repository) holding quarterly access reviews, vendor reports,
   restore tests, dashboard settings and incident records.
9. Device standard for the owner's laptop (disk encryption, lock, updates) with evidence.
10. Vendor file: SOC 2 or ISO reports and DPAs for Supabase, Cloudflare and Anthropic; confirmed regions.
11. Off-project backups including Storage, and a recorded restore of a whole project.
12. MFA (and later SSO) for product admins.
13. Security event logging: keep Supabase Auth and API logs beyond the free plan's window, and alert on unusual
    activity.
14. Retention jobs and a customer data deletion procedure; per-person redaction method for the event log.
15. Privacy notice and consent capture on the driver and carrier link pages; DPA signed with each customer.
16. Incident response rehearsal, recorded.
17. Business continuity plan, including what happens if the founder is unavailable (a named backup with sealed access
    instructions).

### ISO 27001 additions

18. Scope statement, Statement of Applicability (start from the Annex A table in `control-matrix.md`), risk treatment
    plan, internal audit, management review, corrective action log.

## Who must do what

### (a) An outside auditor

- SOC 2: a licensed CPA firm issues the Type I and Type II reports. A readiness assessment first is optional but
  useful.
- ISO 27001: an accredited certification body runs the Stage 1 (documents) and Stage 2 (operation) audits, then yearly
  surveillance audits and recertification every three years.
- A compliance automation platform can collect evidence from GitHub, Cloudflare and Supabase; optional (**owner**).

### (b) A penetration tester

- Test the hosted product before the first paying customer: row-level security between teams and clients, the link
  pages and anon-callable functions, the AI proxy, Edge Functions, sign-in, and the browser app (headers, injection).
- Retest after fixes; repeat yearly and after major changes. Agree test accounts, a test team and a window first.

### (c) The owner

Decisions and money:

- Which certification first, which auditor, and when (budget).
- Whether to move to paid Supabase and Cloudflare plans (backups, point-in-time recovery, longer log retention,
  support).
- Email provider (#104) and identity provider for SSO (#108).
- Whether prompts to Claude may contain personal data, or must be redacted; the Claude API account terms.
- Retention periods; replace Open-Meteo before going commercial.
- Cyber insurance.

Legal review:

- The DPA and privacy notice in `dpdp/`, breach notification duties and timelines (DPDP Board, affected people,
  CERT-In), cross-border transfers, records retention minimums, customer terms and acceptable use.

Settings only the owner can change:

- GitHub: MFA; branch protection (required checks including scans, CODEOWNERS review, no bypass); secret scanning and
  push protection; Dependabot alerts.
- Supabase: MFA on the organisation; confirm sign-up off and token settings; turn on MFA (TOTP) for product admins;
  custom SMTP for sign-in emails; review network restrictions and the security advisor; confirm region.
- Cloudflare: MFA; security headers and CSP (a `_headers` file in the build can carry these, but turning on HSTS and
  any WAF or rate-limiting rules is a dashboard decision); confirm secrets exist only in Production.
- Create the security contact mailbox.

## Rough sequence

| Step | What | Depends on |
|---|---|---|
| 1 | Close #487; MFA everywhere; security mailbox; scans required | Owner settings |
| 2 | Adopt policies; risk register; asset inventory; start the evidence folder | Owner |
| 3 | Vendor file and confirmed regions; off-project backups; retention jobs; consent on link pages | Owner decisions on plans and retention |
| 4 | Lawyer reviews DPA, notice and incident timelines | Owner engages lawyer |
| 5 | Penetration test, fix, retest | Steps 1 to 3 |
| 6 | Optional readiness assessment; then SOC 2 Type I | Steps 1 to 5 |
| 7 | Type II observation window (controls running, evidence collected each month and quarter) | Step 6 |
| 8 | SOC 2 Type II report | End of window |
| 9 | ISO 27001: scope, Statement of Applicability, internal audit, management review, then Stage 1 and Stage 2 | Can overlap step 7 |
