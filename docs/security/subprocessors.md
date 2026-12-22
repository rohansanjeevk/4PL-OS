# Sub-processors and outside services

Every outside service 4PL OS uses, what it is for, what it receives, and where. Locations marked **to confirm** must
be checked in the vendor's dashboard or contract before this list goes to a customer. "Security pages" names the
documents to collect for the vendor file (`policies/vendor-management.md`); fetch the current versions from each
vendor's trust or legal site.

## Sub-processors (receive customer data)

| Vendor | Purpose | Data shared | Location | Security pages to collect | Where in the repo |
|---|---|---|---|---|---|
| **Supabase** | Database (Postgres), Auth (sign-in emails), Storage, Edge Functions, scheduled jobs | All customer data at rest; staff and client user emails | Mumbai per `docs/STATUS.md` – **to confirm** | Supabase Security and Trust Center, SOC 2 report (on request), Data Processing Addendum, Subprocessors list | `supabase/`, `server/`, `src/kernel/providers/supabase.ts` |
| **Cloudflare** | Hosting the static app; the `/api/ai` Pages Function | Request metadata; AI prompts and replies in transit; no data at rest | Global edge – **to confirm** | Cloudflare Trust Hub, Data Processing Addendum, Subprocessors list, certifications page | `functions/api/ai.ts`, `.github/workflows/preview.yml` |
| **Anthropic** | Claude API for AI features and the worker's unattended calls; also hosts the Claude artifact form | Prompts and replies (may include personal data from shipments and documents); the artifact's shared store holds practice data only | Outside India. Public pages read 2026-12-20: inference global by default, data at rest US only, deletion within 30 days (up to 2 years if flagged) — **to confirm** against the account's terms | Anthropic Trust Center, Commercial Terms, Data Processing Addendum, usage and retention policy | `server/ai/handler.ts`, `src/kernel/ai.ts` |

## Outside services (no customer personal data by design)

| Vendor | Purpose | Data shared | Location | Security pages to collect | Where in the repo |
|---|---|---|---|---|---|
| **GitHub** (Microsoft) | Code, issues, CI, Actions secrets, monitoring workflow | Source code, CI logs, incident issues. No customer data | **To confirm** (United States) | GitHub Trust Center, Data Protection Agreement, SOC reports | `.github/` |
| **Google Cloud** (BigQuery) | Reading the public GDELT news dataset, server-side | Rounded positions (about 11 km) and carrier name patterns; no team, place or client names | **To confirm** (GDELT dataset location; query jobs) | Google Cloud Trust Center, Cloud Data Processing Addendum | `server/gdelt/` |
| **Open-Meteo** | Weather forecasts for the worker (#425; free non-commercial terms) | Coordinates rounded to two decimal places; no names, no team | **To confirm** | Open-Meteo terms of use and licence. **Non-commercial terms: switch source before going commercial** | `server/weather/openmeteo.ts` |
| **OpenRouter** | Free model used only in a manual GitHub Actions test workflow | Synthetic prompts only; summaries are public | **To confirm** | OpenRouter privacy policy and terms; the routed model provider's terms | `.github/workflows/openrouter-test.yml`, `scripts/openrouter-ask.py` |
| **Ocean carriers** (Maersk, CMA CGM, Hapag-Lloyd and others) | Track & Trace APIs, switched on per carrier by key | Container or bill of lading numbers | Varies | Each carrier's API terms | `server/carriers/` |
| **Slack, Microsoft Teams** | Optional team channel posts, configured by the customer's admin | Plan name, counts, link to the ops room; no costs or approve links | Varies (the customer's workspace) | Customer-controlled | `server/notify/channels.ts` |

The customer's own tools that read the analytics feed (Power BI and similar) are the customer's processors, not
ours (`server/feed/`).

## Not yet chosen

- **Email provider** for alerts (#104). Alerts are held until one is chosen (`server/notify/edge.ts`). Sign-in
  links use Supabase's built-in sender meanwhile.
- **Identity provider** for single sign-on (#108).
- **A copy of backups outside the project** (#108).

Add each to this file, with its data processing agreement, before it receives any data.

## Change notice

Customers who sign the data processing agreement (`dpdp/data-processing-agreement.md`) should get advance notice
of a new sub-processor. Record each change below.

| Date | Change | Notice given |
|---|---|---|
| 2026-12-19 | First list | – |
| 2026-12-22 | Anthropic location/retention updated from its public pages (read 2026-12-20); Open-Meteo now built (rounded coordinates, worker-side) | – (no customers yet) |
