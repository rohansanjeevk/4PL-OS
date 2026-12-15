import type { Route } from './Shell';
import { Empty } from './bits';

const COPY: Partial<Record<Route, { title: string; slice: number; body: string }>> = {
  orders: {
    title: 'Orders & tendering',
    slice: 2,
    body: 'Order intake, shipment planning, rule-based carrier ranking and a tender waterfall sent through Gmail. It builds on the same event log, so tenders and orders will appear in each shipment’s history.',
  },
  audit: {
    title: 'Freight audit & pay',
    slice: 3,
    body: 'Versioned rate cards, a three-way match of invoice against contract against actual events (detention computed from gate-out and gate-in, not taken from the invoice), disputes, accruals and INR reporting. GST is treated as a pass-through.',
  },
  analytics: {
    title: 'Analytics & report packs',
    slice: 4,
    body: 'OTIF, transit variance, exception rates and cost per kg, TEU or km, plus carrier scorecards fed back into carrier selection and client report packs.',
  },
};

export function Future({ route }: { route: Route }) {
  const c = COPY[route];
  if (!c) return null;
  return (
    <Empty title={`${c.title} arrives in slice ${c.slice}`}>
      <p>{c.body}</p>
    </Empty>
  );
}
