**DRAFT – not adopted.** Owner to review, adopt and date. Legal timelines below are for a qualified lawyer to
confirm before the plan is relied on.

# Incident response plan

| | |
|---|---|
| Owner | The founder (incident lead) |
| Applies to | Any event that could affect the confidentiality, integrity or availability of customer data or the hosted product |
| Review | Every 12 months, after every Severity 1 or 2 incident, and after a rehearsal |

## 1. What counts as an incident

- Personal data or customer data seen, changed, deleted or sent by someone who should not have it (a personal data
  breach under the DPDP Act includes accidental disclosure and loss of access, not only theft).
- A secret exposed (committed to the public repository, pasted somewhere public, leaked by a vendor).
- A vulnerability that is being exploited, or a credible report of one.
- The product down or unusable for customers.
- A vendor notifying us of an incident that affects our data.

## 2. Severity

| Level | Meaning | Examples | Response starts |
|---|---|---|---|
| Sev 1 – critical | Confirmed exposure of personal or customer data, or a production secret exposed, or an attacker active | Service-role key published; one team reads another's data | Immediately, any hour |
| Sev 2 – high | Likely exposure, or a serious vulnerability with no sign of use, or a full outage over 4 hours | A bypass of row-level security found; database unreachable | Within 4 hours |
| Sev 3 – medium | Limited impact, no personal data exposed | A feature broken for all users; a low-risk key exposed and rotated | Next working day |
| Sev 4 – low | Minor or suspected issue | Monitor flaps; a single failed worker run | Within a week |

When unsure, pick the higher level and lower it later.

## 3. Roles for a tiny team

With one person, all roles are the founder's. Name a backup person (a trusted adviser or contractor with no standing
access) who can be called to help communicate and to keep the timeline.

| Role | Does | Today |
|---|---|---|
| Incident lead | Decides severity, contains, fixes, closes | Founder |
| Scribe | Keeps the timeline and evidence | Founder, or the backup |
| Communications | Talks to affected customers, the Board and people | Founder, with lawyer review |
| Legal adviser | Confirms notification duties and wording | Outside lawyer (to be named) |

Contact list (to fill in): lawyer, Supabase support, Cloudflare support, Anthropic support, GitHub support,
CERT-In reporting route, each customer's security contact.

## 4. Steps

1. **Detect and record.** Open a private record (not a public GitHub issue, because the repository is public). The
   monitor's `incident` issues (`.github/workflows/monitor.yml`) are for availability only and must hold no
   sensitive detail. Note the time you became aware.
2. **Assess.** What data, which teams, which people, since when, is it ongoing. Set the severity.
3. **Contain.** Examples: rotate the exposed secret (Cloudflare or Supabase secret, then redeploy); revoke feed,
   sensor or link tokens; remove a member; turn off the AI proxy by removing its key (features fall back to rules);
   pause the worker schedule.
4. **Preserve evidence.** Export relevant rows (`ai_calls`, `worker_runs`, `notifications`, the event log, Supabase
   Auth and API logs) before they age out. Do not alter the event log: it is evidence.
5. **Eradicate and recover.** Fix the cause in a pull request; restore damaged team data with `backup_restore`
   (README "Backups and restore", dry run first); confirm with the tests.
6. **Notify** (section 5).
7. **Review.** Within 10 working days of closing a Sev 1 or 2: what happened, why, what changes. File each change as
   an issue. Record the review in the evidence folder.

## 5. Notification

Under the DPDP Act, the business that decides why and how personal data is processed is the **Data Fiduciary**. For
customer data in 4PL OS that is normally our customer (the 4PL); we are its **Data Processor**. So:

- **To the customer (Data Fiduciary):** tell them without undue delay, and in any case within the period the data
  processing agreement sets (the draft proposes 24 hours from awareness of a personal data breach,
  `dpdp/data-processing-agreement.md`). Give what is known, what is not yet known, and what you are doing. Update as
  facts arrive.
- **To the Data Protection Board of India and to affected people:** the DPDP framework requires the Data Fiduciary to
  inform the Board and each affected person of a personal data breach, with an initial report promptly and a fuller
  report within a fixed period that the Rules set (commonly read as 72 hours for the detailed report). **Lawyer to
  confirm the exact duties and timelines.** Where we are the processor, we support the customer's notices with the
  facts they need. Where we are the Data Fiduciary (our own staff and our own account holders' sign-in data), we
  notify ourselves.
- **To CERT-In:** Indian rules require certain cyber security incidents to be reported to CERT-In within a short
  period (commonly six hours from noticing). **Lawyer to confirm** which incidents apply to us.
- **To vendors:** tell the affected vendor if the incident involves their service.

What a notice to affected people should say, in plain words: what happened, when, what data, the likely
consequences, what we and the customer are doing, what they can do to protect themselves, and who to contact.

## 6. Rehearsal

Once a year, walk through one scenario (for example "the service-role key was committed") end to end, time each
step, and record what was learned.
