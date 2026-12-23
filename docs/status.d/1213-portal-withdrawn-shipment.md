---
section: session-log
---
- Muse, part of #1213: `SHIPMENT_WITHDRAWN` added to `PORTAL_EVENT_TYPES` and `PROJECTED` in `kernel/portal.ts` with portal tests (listed rows, reason never shown, CSV). Webhooks and the analytics feed already read projected shipments, so they exclude a withdrawn shipment once the event reaches them. The `client_safe`/`client_events` migration part waits for the database session; #1213 stays open.
