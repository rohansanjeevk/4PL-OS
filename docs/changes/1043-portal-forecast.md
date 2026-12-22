## Clients see and comment on their demand forecast in the portal (#1043)

A planner shares one client's consensus forecast from Demand planning ("Share this client's forecast"): that client's
own lines with their ranges, nothing else, and never a plan made from practice history. The client portal gains a
Demand forecast tab with each period's forecast and likely range, where the client comments on a period with a
proposed figure. A proposal changes nothing by itself; a planner accepts or declines it, an acceptance changes the
draft plan with the client named as the source, and the client sees the decision. The database half (the client-safe
copy and the `propose_portal_forecast` function) is migration `20261222230000_demand_client_proposal.sql`.
