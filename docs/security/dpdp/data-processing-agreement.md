**DRAFT for review by a qualified lawyer. Not legal advice and not in force.**

# Data processing agreement (template)

Under India's Digital Personal Data Protection Act, 2023 and the rules made under it (together, **the DPDP law**).

This template is for a contract between a 4PL business that uses 4PL OS (the **Customer**, acting as **Data
Fiduciary**) and the provider of 4PL OS (the **Provider**, acting as **Data Processor**). Square brackets mark choices
to make. Section numbers of the Act and Rules are deliberately not cited; the lawyer should add them.

---

**Parties**

1. [Customer legal name], [address] (the Customer).
2. [Provider legal name], [address] (the Provider).

**Background.** The Customer uses 4PL OS, a hosted logistics operating system, under the [main agreement, date] (the
Main Agreement). In doing so the Provider processes personal data on the Customer's behalf. This agreement sets the
terms of that processing, as the DPDP law requires processing by a Data Processor to be under a valid contract.

## 1. Definitions

Words defined in the DPDP law (personal data, Data Principal, Data Fiduciary, Data Processor, personal data breach,
processing, the Board) have the same meaning here. **Customer Personal Data** means personal data the Provider
processes for the Customer under the Main Agreement.

## 2. Roles

2.1 The Customer decides the purpose and means of processing and is the Data Fiduciary. The Provider processes Customer
Personal Data only on the Customer's behalf and is the Data Processor.

2.2 The Customer remains responsible under the DPDP law for processing done on its behalf, including giving notice to
and getting consent from Data Principals, or relying on a legitimate use the law allows.

2.3 For personal data the Provider handles for its own purposes (for example, its own billing contacts and the
security logs of its service), the Provider is the Data Fiduciary and this agreement does not apply.

## 3. Instructions

3.1 The Provider processes Customer Personal Data only to provide 4PL OS as described in the Main Agreement and
Schedule 1, and on the Customer's other documented instructions. Using the product's features, settings and
invitations counts as instructions.

3.2 The Provider tells the Customer promptly if it believes an instruction breaks the DPDP law.

3.3 The Provider does not sell Customer Personal Data, use it to train AI models, or use it for its own purposes.

## 4. Security safeguards

4.1 The Provider keeps reasonable security safeguards to prevent personal data breaches, including those in Schedule 2.

4.2 The Provider ensures that anyone it allows to process Customer Personal Data is bound by confidentiality.

4.3 The Provider may update its safeguards provided the overall level of protection does not fall.

## 5. Sub-processors

5.1 The Customer authorises the sub-processors listed in Schedule 3.

5.2 The Provider gives [30] days' notice of a new sub-processor that will process Customer Personal Data. The Customer
may object on reasonable grounds; if the parties cannot agree, the Customer may end the affected service and receive a
pro-rata refund of prepaid fees.

5.3 The Provider imposes data protection terms on each sub-processor no less protective than this agreement, and is
responsible to the Customer for each sub-processor's processing.

## 6. Transfers outside India

6.1 Customer Personal Data is stored in [India (Supabase, Mumbai region) – to confirm]. Some processing takes place
outside India as described in Schedule 3, in particular calls to the Claude API made by the product's AI features.

6.2 The Provider will not transfer Customer Personal Data to a country or territory that the Government of India has
restricted by notification under the DPDP law, and will tell the Customer promptly if a listed transfer becomes
restricted.

6.3 [Option: the Customer may ask for the AI features to be switched off for some or all of its clients, so that
prompts carrying their data are not sent to the Claude API; the product then uses its rule-based fallbacks. Built in
the browser app as a per-client setting (`CLIENT_AI_SET`); the server side is to come (#487). Lawyer and owner to
confirm the wording once it is complete.]

## 7. Personal data breaches

7.1 The Provider notifies the Customer of a personal data breach affecting Customer Personal Data without undue delay
and in any case within [24] hours of becoming aware of it.

7.2 The notice gives, as far as then known: what happened and when, the categories and approximate number of Data
Principals and records, the likely consequences, the measures taken or proposed, and a contact. The Provider updates
the Customer as more is known.

7.3 The Provider gives the Customer the information and help it reasonably needs to inform the Board and affected Data
Principals within the periods the DPDP law sets. Unless the law requires otherwise or the Customer asks in writing,
the Provider does not itself notify Data Principals or the Board about Customer Personal Data.

7.4 The parties also cooperate on any report to CERT-In that applicable Indian rules require. [Lawyer to confirm which
party reports and within what period.]

## 8. Data Principals' rights

8.1 The Provider passes to the Customer, within [3] working days, any request it receives from a Data Principal about
Customer Personal Data, and does not answer it except as the Customer instructs.

8.2 The Provider helps the Customer answer requests to access, correct, complete, update or erase personal data, and
grievances, within [10] working days of the Customer's request, using the product's features where possible.

## 9. Retention, return and deletion

9.1 The Provider keeps Customer Personal Data only as long as needed to provide the service, or for the periods the
Customer sets in Schedule 1.

9.2 Where the Customer tells the Provider that consent has been withdrawn or the purpose is no longer served, the
Provider erases the relevant Customer Personal Data within [30] days, except where the law requires it to be kept.

9.3 When the Main Agreement ends, the Provider [returns Customer Personal Data in a machine-readable format (the
product's event log export and the analytics feed) and then] deletes it, including from its backup history (which
purges changes older than 30 days), within [60] days, and confirms deletion in writing.

## 10. Records, information and audit

10.1 The Provider makes available information reasonably needed to show compliance with this agreement, including this
security pack, current sub-processor list and, once obtained, independent audit reports or penetration test summaries.

10.2 The Customer may audit once a year on [30] days' notice, at its own cost, through an independent auditor bound by
confidentiality, without disrupting the service. Independent reports supplied under 10.1 are used first where they
cover the question.

## 11. Children and others needing a guardian

The service is not designed to process the personal data of children or of persons with a disability who have a
lawful guardian. The Customer will not use it for such data without telling the Provider and agreeing the additional
measures the DPDP law requires.

## 12. Liability and conflict

12.1 Liability under this agreement is subject to the limits in the Main Agreement, [except ...].

12.2 If this agreement and the Main Agreement conflict on the protection of personal data, this agreement prevails.

## 13. Term

This agreement lasts as long as the Provider processes Customer Personal Data.

---

## Schedule 1 – Processing details

| | |
|---|---|
| Purpose | Running the Customer's logistics operations in 4PL OS: shipments, orders, tenders, tracking, proof of delivery, client portal, alerts, analytics |
| Data Principals | The Customer's staff; the Customer's clients' users of the portal; drivers; consignees and receivers; carrier and partner contacts |
| Personal data | Names, work emails, phone numbers, sign-in records, roles; driver phone numbers; delivery photos, signatures, receiver names; location shared by a driver on delivery (only if the driver chooses); names and addresses in shipping documents and partner files |
| Sensitive data | None intended. The Customer will not upload government identity numbers, payment card numbers or health data |
| Retention | [Customer to set; see `docs/security/policies/data-retention.md` for proposals] |
| Duration | Term of the Main Agreement |

## Schedule 2 – Security safeguards

Summarised from `docs/security/overview.md`:

1. Each customer's data separated by database row-level security; roles for viewer, contributor and admin; client
   users limited to an allowlisted copy of their own client's data.
2. Sign-in by emailed link; no self sign-up; admin invitation only. [MFA for admins – to be added.]
3. Encryption in transit (HTTPS) and at rest (provided by the hosting vendors).
4. Server secrets kept out of the browser and code; links and keys stored only as hashes and with expiry.
5. Append-only event log with tamper evidence; a log of AI calls without prompt content.
6. 30-day change history with tested restore.
7. Monitoring of service health every 30 minutes.
8. Changes through pull requests with automated tests, secret/dependency/CodeQL scans in CI, and an enforced
   content security policy on the hosted site. [Scans are not required checks yet.]
9. Incident response plan with notice to the Customer under clause 7.
10. [Annual independent penetration test – to be arranged.]

## Schedule 3 – Authorised sub-processors

| Sub-processor | Purpose | Location |
|---|---|---|
| Supabase | Database, sign-in, file storage, server functions | [India, Mumbai – to confirm] |
| Cloudflare | Hosting the application and the AI proxy | [Global edge – to confirm] |
| Anthropic | AI features (Claude API) | [Outside India: inference global by default, data at rest US only, per Anthropic's public pages read 2026-12-20 – lawyer/owner to confirm against the account's terms] |

Full list and change log: `docs/security/subprocessors.md`.
