---
section: must-know
---
- #1187 (artifact session): `planning.stock` is built on the agents' contract: `kernel/planningdesk.ts` (the judgement,
  pure), `kernel/agents/planning.ts` (the duty) and `ui/PlanningDesk.tsx` (Analytics → Planning desk). No new event type.
  Its action writes nothing, contacts nobody and can never go alone; approving one records the decision only. A decision's
  id is the plan's cycle, the item, the site and what left its range, so it is raised once a cycle. For the worker (#1191):
  it needs only events and shipments, but `propose` reads the whole sales history, so give it all events.
