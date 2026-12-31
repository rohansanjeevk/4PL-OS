## Chase carriers: filter the chase list by queue (#1910)

The Chase carriers list now filters to waiting for a person, approved but not sent, sent, dismissed, or all chases, with an N of M shown count and an empty-queue message; the filter buttons are taller on a phone. The rule is defined once in `kernel/outreach.ts` (`filterChases`), using the same statuses each card already states, so filter and cards never disagree. No metrics or README change; no new events; approval, alone-limit and sending rules are unchanged, and nothing is recorded from the filter.
