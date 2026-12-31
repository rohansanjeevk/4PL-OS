## Alerts inbox: filter the alert list by queue (#1948)

The alerts inbox now filters to unread, read, or all alerts, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/inbox.ts` (`filterInbox`), using the same read-set meaning as the unread count in the header, so queue and count never disagree. No metrics or README change; no new events; read state, marking read and opening plans, radar warnings and notes are unchanged.
