## Customs tariff: filter the schedules imported list by queue (#2074)

The Schedules imported list on Customs tariff now filters to needs attention (sample rates or parts still missing), in use, sample, parts missing, older, or all schedules, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All schedules is the default, and the schedule in use stays whatever queue is shown.

The rule is defined once in `kernel/tariff.ts` (`filterSchedules`), using the same sample, parts-in and in-use facts each row states; in use, parts missing and older partition the list, and a sample schedule can also be in use. No `metrics.ts` or README change; no new events; importing, lookup, exemptions and duty are unchanged.
