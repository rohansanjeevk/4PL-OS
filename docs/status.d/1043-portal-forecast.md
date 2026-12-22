---
section: must-know
---
- #1043 (code session): new event `DEMAND_FORECAST_SHARED {client, cycle, grain, status, lines}` (kernel/demand.ts
  `shareForecastEvent`, family `exceptions`); `DEMAND_FORECAST_SHARED`, `DEMAND_CLIENT_PROPOSAL_SET` and
  `DEMAND_CLIENT_PROPOSAL_DECIDED` join `PORTAL_EVENT_TYPES`; `portalForecast(events, client)` is the portal's view.
  A client user writes `DEMAND_CLIENT_PROPOSAL_SET` only through the database function `propose_portal_forecast`
  (supabase/migrations/20261222230000_demand_client_proposal.sql, not yet applied: the database session applies it).
  No `KernelApi` change.
