# Security questionnaire answers

Ready answers to common customer security questions (in the style of SIG Lite, CAIQ and typical vendor forms). They
describe the **standalone hosted product** as of 2026-12-19. Each answer is honest about gaps; do not soften them when
pasting into a customer's form. Re-check every answer against `control-matrix.md` before sending.

Answer key: **Yes**, **Partly**, **No**, **Planned**.

## Company and governance

1. **Do you have an information security policy?** Partly. Draft policies exist (`policies/`); none is formally adopted
   yet.
2. **Who is responsible for security?** The founder. There is one person today; an outside reviewer is used for code
   review.
3. **Do you hold SOC 2, ISO 27001 or similar certification?** No. A roadmap to SOC 2 Type I, then Type II and
   ISO 27001 is in `certification-roadmap.md`. Our hosting vendors hold their own certifications (vendor claims, to be
   confirmed from their reports).
4. **Do you perform risk assessments?** Partly. An outside code review was done in December 2026 and its findings are
   being fixed (issue #487). No formal risk register yet.
5. **Do you carry cyber insurance?** No (owner to decide).

## People

6. **Are employees background-checked and bound by confidentiality?** Not applicable today (no employees). Planned for
   the first hire or contractor.
7. **Do staff receive security training?** No formal programme yet. Planned with the first hire.
8. **How are leavers' access removed?** Process drafted (`policies/access-control.md`): within 24 hours, with secret
   rotation.

## Access control and identity

9. **Is access role-based?** Yes. Viewer, contributor, admin and client user roles, enforced by database row-level
   security. Some permission checks are being strengthened on the server
   (#487).
10. **Is each customer's data isolated?** Yes, by row-level security on team id for every table and storage folder. Team
    creation rules are being tightened (#487).
11. **Do you support single sign-on (SAML or OIDC)?** No. Planned (#108).
12. **Do you support multi-factor authentication?** No for product users today; sign-in is by an emailed one-time link.
    MFA for admins is planned. MFA on our own privileged vendor accounts: to confirm.
13. **How do users sign in?** An emailed sign-in link (Supabase Auth). Self sign-up is off; an admin invites people.
    Access tokens last one hour with refresh-token rotation.
14. **Can client users see our costs or other clients?** No. Client users read only an allowlisted copy of their own
    client's shipment events; costs, margins, rates and notes never enter it.
15. **How do people without accounts (drivers, carriers, consignees) get access?** Through single-purpose links: 32
    random bytes, stored only as a hash, expiring, limited to one shipment, tender or plan.
16. **Do you review access regularly?** No. Quarterly reviews are in the draft access-control policy.

## Data protection

17. **Is data encrypted in transit?** Yes. All traffic uses HTTPS, provided by Cloudflare and Supabase, with HSTS
    and other security headers on the standalone site (`scripts/security-headers.mjs`).
18. **Is data encrypted at rest?** Yes, by the hosting vendors (Supabase database and storage). This is the vendor's
    control; we do not manage our own encryption keys.
19. **Where is data stored?** Supabase, Mumbai region (to confirm). See `data-map.md`.
20. **Does any data leave India?** Yes. AI features send prompts (shipment facts and document text, which can contain
    names and phone numbers) to the Claude API, outside India (inference global by default and data at rest in the
    US per Anthropic's public pages read 2026-12-20; account terms to confirm). An admin can switch AI
    off for one client or for every client (Sim & data → Security and privacy, `CLIENT_AI_SET`); the browser app then
    holds back every call carrying that client's data and uses the rules (`src/kernel/ai.ts`,
    `tests/logic/aiofftest.ts`). The same rule in the Claude proxy and the scheduled worker is still to come (#487). A news scan sends only rounded positions and carrier names to Google BigQuery.
21. **Do you use customer data to train AI models?** No. We do not train models. Confirm the Claude API account's terms
    on training and retention before quoting.
22. **Do you log AI prompts?** No. Only size, tokens, cost and outcome are logged.
23. **How long do you keep data?** Today, most data is kept until deleted; the backup history is kept 30 days. A
    retention schedule is proposed (`policies/data-retention.md`) and will be set per customer.
24. **Can you delete our data at contract end?** Yes, by deleting the team (cascade), with backup history purged within
    30 days. Storage files must be deleted separately; the procedure is not yet written down.
25. **Do you comply with the DPDP Act 2023?** Partly. We act as Data Processor for your data. A draft data processing
    agreement and privacy notice template are ready for legal review (`dpdp/`). Consent capture on the driver page and
    a per-person erasure feature are not built yet.

## Application and infrastructure security

26. **Where is the product hosted?** Cloudflare Pages (application and AI proxy) and Supabase (database, sign-in,
    storage, server functions). No servers of our own.
27. **Are secrets kept out of the client and the code?** Yes. The build refuses a key that looks secret; server keys
    live only in Cloudflare and Supabase secret stores. The repository is public, so CI runs gitleaks and a
    build-secret check on every pull request (`.github/workflows/security.yml`).
28. **Do you use a web application firewall or rate limiting?** Partly. Platform defaults from Cloudflare and Supabase
    only (unverified); none configured by us.
29. **Do you set security headers and a content security policy?** Yes. Headers ship with the standalone build and
    the CSP (no inline scripts, eval or outside hosts) is enforced since #737, after CI walked the app with it in
    Chromium; that walk now runs on every pull request.
30. **Is there an audit trail?** Yes. Every change is an event in an append-only log, with the writer stamped by the
    database, and shipment histories are hash-chained and sealed so tampering shows. Server-side checks on the log are being
    strengthened (#487). Reads are
    not logged.
31. **How is AI use controlled?** A server proxy: signed-in members only, a daily budget per person, every call logged.
    A person approves anything that contacts a client or spends money above an admin-set limit that starts at zero.

## Secure development and vulnerability management

32. **Do you follow a secure development life cycle?** Partly. Every change is a pull request with five required
    automated checks (type check, unit tests, build, bundle check, browser tests) and database policy tests. No
    required human review yet; draft policy in `policies/secure-development.md`.
33. **Do you scan for vulnerabilities?** Yes, in CI: gitleaks, dependency audit, CodeQL, Dependabot and a check
    that no secret reaches the build. They are not required checks yet, and no outside penetration test has
    happened.
34. **Have you had a penetration test?** No. Planned before the first paying customer, then yearly.
35. **What are your patch timelines?** Draft: critical 48 hours, high 7 days, medium 30 days, low 90 days
    (`policies/vulnerability-management.md`).
36. **Do you have a responsible disclosure process?** Planned. Text drafted; needs a security contact mailbox.

## Operations, incidents and continuity

37. **Do you monitor the service?** Yes, for availability: every 30 minutes the page, the AI proxy, the link function
    and the background worker are checked, and failures alert the owner. No security event monitoring yet.
38. **Do you have an incident response plan?** Partly. Drafted with severity levels and customer notice within 24 hours
    of a personal data breach (`policies/incident-response.md`); not adopted or rehearsed.
39. **How are backups done?** Every change to team data and memberships is kept for 30 days and a team can be restored
    to any moment in that window (tested automatically). There is no copy outside the database project and file
    storage is not backed up; this must change before paying customers.
40. **Do you have a business continuity and disaster recovery plan?** No. Targets are proposed (24-hour recovery point,
    8-hour recovery time) in `policies/backup-and-recovery.md`. The product depends on one person.
41. **Do you use sub-processors?** Yes: Supabase, Cloudflare and Anthropic for customer data; others receive no
    customer personal data. See `subprocessors.md`. Advance notice of changes is in the draft DPA.
42. **Can we audit you?** Yes, under the draft DPA (once a year, on notice). Independent reports will be offered once
    obtained.
