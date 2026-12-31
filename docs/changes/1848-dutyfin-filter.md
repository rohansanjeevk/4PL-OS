## Duty financing: filter the assessment list by queue (#1848)

The Duty financing panel now has a queue filter (all, waiting for a person, requested, no practice offer) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/dutyfin.ts` (`filterDutyFin`), using the same waiting/requested/no-offer meanings as the duty-financing summary. No metrics or README change; no new events; offer, request and limit rules unchanged. Sandbox simulated lender only; nothing sent, borrowed or paid.
