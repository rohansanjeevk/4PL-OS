## Recoveries: filter the ledger by queue, including due a chase (#1856)

The Recoveries ledger now has a queue filter (open, due a chase, finished, all) with a shown count, wrapping on a phone, so an operator can work the chase queue without scanning every open case. The filter rule is defined once in `kernel/recovery.ts` (`filterRecoveries`), reusing `isOpen` and `chaseDue` so the queue and the chase count never disagree. No metrics or README change; no new events; raise, chase, realise, reject, write-off and gainshare rules unchanged. Only money that comes back counts as recovered.
