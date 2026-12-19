**DRAFT – not adopted.** Owner to review, adopt and date.

# Vendor management policy

| | |
|---|---|
| Owner | The founder |
| Applies to | Every outside service that stores, processes or can reach customer data or production systems |
| Review | Every 12 months |

## 1. Before using a new vendor

1. Write down what it is for and what data it will receive (add it to `docs/security/subprocessors.md` and
   `docs/security/data-map.md`).
2. Prefer a design that sends it no personal data (as the GDELT scan does with rounded positions).
3. For a vendor that will receive customer personal data, collect and file:
   - its security certifications or audit reports (SOC 2 Type II or ISO 27001);
   - its data processing agreement, signed or accepted for our account;
   - where it stores and processes data;
   - its list of its own sub-processors;
   - its breach notification commitment;
   - whether it uses our data to train models, and how to opt out.
4. Check the licence and commercial terms. Open-Meteo's free tier is for non-commercial use only; switch the source
   before the product is sold.
5. Owner approves in writing (an issue comment is enough) before any data is sent.

## 2. Tiers

| Tier | Meaning | Today | Review |
|---|---|---|---|
| 1 | Holds or processes customer personal data | Supabase, Cloudflare, Anthropic | Yearly: re-collect reports, check DPA and region |
| 2 | Production access or secrets, no customer personal data | GitHub, Google Cloud (BigQuery), carrier APIs | Yearly: check terms and our account security |
| 3 | No customer data | Open-Meteo, OpenRouter (synthetic test data only) | When terms change |

## 3. Our side of each vendor account

- Owner's account with MFA; keys scoped to the purpose; keys rotated when someone leaves or a key may be exposed.
- Usage caps where the vendor offers them (AI budgets in `server/ai/handler.ts`; GDELT byte caps in `server/gdelt/`).

## 4. Leaving a vendor

Keep an exit note per Tier 1 vendor: how to export the data, where it would go, and how to confirm deletion.

## 5. Customer notice

Customers under the data processing agreement get notice before a new Tier 1 sub-processor is used, with time to
object (`docs/security/dpdp/data-processing-agreement.md`).
