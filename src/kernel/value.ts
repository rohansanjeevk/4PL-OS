// What the OS itself delivered in a period, with each figure traceable to the records behind it.
//
// Two kinds of figure are kept strictly apart. Measured figures are sums of things that happened
// (an invoice line that exceeded its contract). Estimated figures rest on a model or an assumption
// (what a delay would have cost had a plan not been approved) and always say which.
import { savingOf } from './jointmoves';
import type { ExceptionState, ShipmentState } from './types';
import type { InvoiceState } from './audit';
import { conv } from './audit';
import type { PlanState } from './ops';
import type { StagingItem } from './intake';
import { DEFAULT_COST } from './twin';
import { shipSla } from './sla';
import { PARTY } from './ref';

const H = 36e5;
export interface ValueItem {
  label: string;
  sub?: string;
  amount?: number;
  shipmentId?: string;
}
export interface ValueLine {
  id: 'overbilling' | 'plans' | 'warnings' | 'hours';
  title: string;
  amount: number;
  unit: 'INR' | 'count' | 'hours';
  basis: 'measured' | 'estimated';
  headline: string;
  how: string;
  items: ValueItem[];
}
export interface Assumptions {
  minutesPerUpdate: number; // keying one status update by hand
  minutesPerInvoice: number; // checking one carrier invoice by hand
}
export const DEFAULT_ASSUMPTIONS: Assumptions = { minutesPerUpdate: 3, minutesPerInvoice: 12 };

export type ValueQueue = 'attention' | 'measured' | 'estimated' | 'delivered' | 'all';
/** Which value lines a queue shows, by the same basis and amount each line states: needs attention is an estimate
 *  resting on an assumption, or a line with nothing delivered in the period; delivered is measured with something
 *  delivered, so the two partition the lines, as do measured and estimated. Exactly nothing delivered needs a look. */
export function filterValueLines<T extends Pick<ValueLine, 'amount' | 'basis'>>(lines: readonly T[], q: ValueQueue): T[] {
  if (q === 'all') return [...lines];
  if (q === 'measured' || q === 'estimated') return lines.filter((l) => l.basis === q);
  if (q === 'delivered') return lines.filter((l) => l.basis === 'measured' && l.amount > 0);
  return lines.filter((l) => l.basis === 'estimated' || l.amount <= 0);
}

export function valueDelivered(
  f: { from: number; to: number; client?: string },
  ctx: { invoices: InvoiceState[]; plans: PlanState[]; staging: StagingItem[]; exceptions: ExceptionState[]; shipments: Map<string, ShipmentState> },
  a: Assumptions = DEFAULT_ASSUMPTIONS,
) {
  const inRange = (t: number | undefined) => t != null && t >= f.from && t < f.to;
  const clientOf = (sid: string | undefined) => (sid ? ctx.shipments.get(sid)?.plan.clientId : undefined);
  const ofClient = (sid: string | undefined) => !f.client || clientOf(sid) === f.client;
  const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

  // 1. overbilling caught by freight audit
  const invs = ctx.invoices.filter((i) => inRange(i.receivedAt));
  const scoped = f.client ? invs.filter((i) => i.matches.some((l) => clientOf(l.shipmentId) === f.client)) : invs;
  const over = scoped.filter((i) => i.overbilledInr > 0).sort((x, y) => y.overbilledInr - x.overbilledInr);
  const caught = over.reduce((s, i) => s + i.overbilledInr, 0);
  const recovered = scoped.reduce((s, i) => s + (i.credit ? conv(i.credit, i.ccy, 'INR') : 0), 0);
  const overbilling: ValueLine = {
    id: 'overbilling',
    title: 'Overbilling caught',
    amount: caught,
    unit: 'INR',
    basis: 'measured',
    headline: over.length ? `${money(caught)} on ${over.length} of ${scoped.length} carrier invoices${recovered ? `; ${money(recovered)} credited back so far` : ''}` : `No overbilling found on ${scoped.length} carrier invoices`,
    how: 'The amount by which carrier invoice lines exceeded the tendered rate or the rate card, or billed something the events do not support. Summed from the invoices received in the period.',
    items: over.slice(0, 40).map((i) => ({ label: `${i.number} · ${PARTY[i.partyId]?.name ?? i.partyId}`, sub: i.status, amount: i.overbilledInr })),
  };

  // 2. plans a person approved, at the twin's estimate when they approved
  const decided = ctx.plans.filter((p) => p.decided && inRange(p.decided.at) && p.decided.approved.length > 0 && (!f.client || p.perShip.some((x) => x.clientId === f.client)));
  let net = 0;
  const planItems: ValueItem[] = [];
  for (const p of decided) {
    const acts = p.actions.filter((x) => p.decided!.approved.includes(x.id) && (!f.client || x.clientId === f.client));
    if (!acts.length) continue;
    const spend = acts.reduce((s, x) => s + x.costInr, 0);
    const avoided = savingOf(acts); // moves on one shipment do not add up (#1592)
    net += avoided - spend;
    // how it turned out, for the shipments that have since been delivered
    const done = p.perShip.filter((x) => ctx.shipments.get(x.sid)?.actualDelivery);
    const late = done.filter((x) => {
      const s = ctx.shipments.get(x.sid)!;
      return (s.actualDelivery! - s.plannedEta) / H > shipSla(s).etaDriftH;
    }).length;
    const expected = done.reduce((s, x) => s + x.pBase, 0);
    planItems.push({
      label: `${p.ref} · ${p.incidentTitle}`,
      sub: `${acts.length} move${acts.length === 1 ? '' : 's'}, ${money(spend)} spent, ${money(avoided)} of delay cost expected to be avoided${done.length ? `. Delivered since: ${late} of ${done.length} late, against ${expected.toFixed(1)} expected with no action` : ''}`,
      amount: avoided - spend,
    });
  }
  const plans: ValueLine = {
    id: 'plans',
    title: 'Delay cost avoided by approved plans',
    amount: net,
    unit: 'INR',
    basis: 'estimated',
    headline: planItems.length ? `${money(net)} net across ${planItems.length} approved plan${planItems.length === 1 ? '' : 's'}` : 'No ops room plan was approved in this period',
    how: `An estimate, not a measurement. For each move a person approved, the twin's forecast at the time of how much late-delivery cost it would avoid, less what the move cost. Lateness is costed at each shipment's cost of lateness when the plan was made: agreed penalties and stock-out costs where they were set, otherwise ${money(DEFAULT_COST.standard)} a day (${money(DEFAULT_COST.premium)} for a premium client) as an assumption. What would have happened without the plan can never be observed.`,
    items: planItems.sort((x, y) => (y.amount ?? 0) - (x.amount ?? 0)),
  };

  // 3. warnings raised before the delay or the charge arrived
  const early = ctx.exceptions.filter((x) => (x.rule === 'RADAR' || x.rule === 'FREE_TIME') && inRange(x.openedAt) && ofClient(x.shipmentId));
  const radarN = early.filter((x) => x.rule === 'RADAR').length;
  const warnings: ValueLine = {
    id: 'warnings',
    title: 'Early warnings raised',
    amount: early.length,
    unit: 'count',
    basis: 'measured',
    headline: early.length ? `${radarN} shipment${radarN === 1 ? '' : 's'} flagged by the radar before the carrier revised anything, ${early.length - radarN} container free-time warning${early.length - radarN === 1 ? '' : 's'}` : 'None in this period',
    how: 'A count of exceptions the OS raised from its own reading of the network or of the container clocks, before a carrier update or a charge. It counts warnings, not what each one saved.',
    items: early.slice(0, 40).map((x) => ({ label: ctx.shipments.get(x.shipmentId)?.plan.ref ?? x.shipmentId, sub: x.title, shipmentId: x.shipmentId })),
  };

  // 4. manual work replaced
  const posted = ctx.staging.filter((x) => x.status === 'posted' && inRange(x.postedAt));
  const updates = posted.reduce((s, x) => s + x.candidates.length, 0);
  const clean = scoped.filter((i) => i.overbilledInr === 0 && i.status !== 'Review' && i.status !== 'Disputed').length;
  const hrs = (updates * a.minutesPerUpdate + clean * a.minutesPerInvoice) / 60;
  const hours: ValueLine = {
    id: 'hours',
    title: 'Manual work replaced',
    amount: hrs,
    unit: 'hours',
    basis: 'estimated',
    headline: `${hrs.toFixed(1)} hours: ${updates} status update${updates === 1 ? '' : 's'} read from documents, emails and files, ${clean} invoice${clean === 1 ? '' : 's'} matched with no query`,
    how: `The counts are measured. The hours are an estimate: ${a.minutesPerUpdate} minutes to key one status update by hand and ${a.minutesPerInvoice} minutes to check one invoice against its contract. Change the minutes to match your own team.`,
    items: [
      { label: 'Status updates posted from intake', sub: `${posted.length} document${posted.length === 1 ? '' : 's'} or message${posted.length === 1 ? '' : 's'}`, amount: updates },
      { label: 'Carrier invoices matched with no query', amount: clean },
    ],
  };
  return { lines: [overbilling, plans, warnings, hours], measuredInr: caught, recoveredInr: recovered, estimatedInr: net, hours: hrs };
}
