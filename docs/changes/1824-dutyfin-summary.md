## Duty financing: operator summary of practice offers and requests (#1824)

The Duty financing panel now opens with a summary defined once in `kernel/metrics.ts` (`dutyFinSummary`): how many simulated assessments have a practice offer, how many a person has requested with their simulated duty and illustrative fee totals, how many wait, and how many get no practice offer. Eligibility reuses `dutyOffer`, so the summary and the rows never disagree. Sandbox simulated lender only; no new events and nothing is sent, borrowed or paid.
