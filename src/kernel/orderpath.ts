// Order to invoice (#1467): a view of existing projections, never a second source of shipment or billing truth.
import type { OrderState, LoadState } from './orders';
import type { KernelEvent, ShipmentState } from './types';
import type { BillRow, ClientInvoiceState } from './billing';
import type { Receivable } from './payables';
import { canonicalRef } from './ref';

export type PathStepId = 'ordered' | 'planned' | 'carrier' | 'booked' | 'moving' | 'delivered' | 'proof' | 'priced' | 'draft' | 'approved' | 'paid';
export interface PathStep { id: PathStepId; label: string; done: boolean; at?: number }
export interface PathGap { reason: string; screen: string }
export interface OrderPath { steps: PathStep[]; gap?: PathGap }
export interface OrderPathInput {
  order: OrderState;
  load?: LoadState;
  shipment?: ShipmentState;
  bill?: BillRow;
  invoices: readonly ClientInvoiceState[];
  receivables: readonly Receivable[];
  events: readonly KernelEvent[];
}
const latest = (xs: (number | undefined)[]) => { const values = xs.filter((x): x is number => x != null && Number.isFinite(x)); return values.length ? Math.max(...values) : undefined; };
const earliest = (xs: (number | undefined)[]) => { const values = xs.filter((x): x is number => x != null && Number.isFinite(x)); return values.length ? Math.min(...values) : undefined; };
const step = (id: PathStepId, label: string, done: boolean, at?: number): PathStep => ({ id, label, done, ...(done && at != null ? { at } : {}) });

/** Derive visible steps and one current gap from the order, load, shipment, billing and receivables projections. */
export function orderPath({ order, load, shipment, bill, invoices, receivables, events }: OrderPathInput): OrderPath {
  const active = shipment ? invoices.find(i => i.status !== 'void' && canonicalRef('client', i.clientId) === canonicalRef('client', order.clientId) && i.lines.some(l => l.shipmentId === shipment.id)) : undefined;
  const voided = shipment && invoices.some(i => i.status === 'void' && canonicalRef('client', i.clientId) === canonicalRef('client', order.clientId) && i.lines.some(l => l.shipmentId === shipment.id));
  const receivable = active && receivables.find(r => r.invoiceId === active.id);
  const paid = !!(receivable && receivable.amountInr > 0 && receivable.receivedInr > 0 && receivable.outstandingInr <= 0.005);
  const planned = !!load || !!order.poolId;
  const poolBooked = !!order.poolId && events.some(e => e.type === 'SHARED_LOAD_BOOKED' && e.poolId === order.poolId);
  const agreed = poolBooked || (!!load && load.legs.length > 0 && load.legs.every(l => !!l.accepted));
  const booked = !!shipment && (load?.status === 'Booked' || poolBooked);
  const movement = shipment && earliest(shipment.legs.flatMap(l => l.milestones.map(m => m.act)));
  const proofAt = shipment && earliest(shipment.events.flatMap(e => e.type === 'POD_UPLOADED' || (e.type === 'MILESTONE' && e.classifier === 'ACT' && e.pod) ? [e.occurredAt] : []));
  const bookedAt = load && latest(events.filter(e => e.type === 'LOAD_BOOKED' && e.loadId === load.id).map(e => e.recordedAt));
  const poolAt = order.poolId && events.find(e => e.type === 'SHARED_LOAD_APPROVED' && e.pool.id === order.poolId)?.recordedAt;
  const receipts = active ? events.filter(e => e.type === 'RECEIPT_RECORDED' && e.invoiceId === active.id) : [];
  // The receivables projection does not keep a settlement time for multiple receipts.
  const paidAt = paid && receipts.length === 1 ? receipts[0].occurredAt : undefined;
  const steps = [
    step('ordered', 'Ordered', true, order.createdAt),
    step('planned', 'Planned', planned, load?.createdAt ?? (poolAt || undefined)),
    step('carrier', 'Carrier agreed', agreed, agreed && load ? latest(load.legs.map(l => l.accepted?.respondedAt)) : undefined),
    step('booked', 'Booked', !!booked, bookedAt),
    step('moving', 'Moving', movement != null, movement),
    step('delivered', 'Delivered', shipment?.actualDelivery != null, shipment?.actualDelivery),
    step('proof', 'Proof received', !!shipment?.podUploaded, proofAt),
    step('priced', 'Priced', !!active || (shipment?.actualDelivery != null && bill?.revenueInr != null)),
    step('draft', 'On a draft invoice', !!active, active?.draftedAt),
    step('approved', 'Approved', active?.status === 'approved', active?.decidedAt),
    step('paid', 'Paid', paid, paidAt),
  ];
  let gap: PathGap | undefined;
  if (order.status === 'Cancelled') gap = { reason: 'This order was cancelled.', screen: 'Orders' };
  else if (!planned) gap = { reason: 'Plan this order into a load.', screen: 'Orders' };
  else if (order.poolId && !load && !shipment) gap = { reason: 'This shared load is waiting to be offered to carriers and booked.', screen: 'Orders → Shared loads' };
  else if (!agreed) gap = { reason: 'A carrier has not agreed to every leg.', screen: 'Orders → Loads & tenders' };
  else if ((load?.status === 'Booked' || poolBooked) && !shipment) gap = { reason: 'The booked shipment is not available.', screen: 'Orders → Loads & tenders' };
  else if (!booked) gap = { reason: 'The covered load has not been booked.', screen: 'Orders → Loads & tenders' };
  else if (movement == null) gap = { reason: 'No movement has been reported.', screen: 'Shipment detail' };
  else if (shipment?.actualDelivery == null) gap = { reason: 'Delivery has not been reported.', screen: 'Shipment detail' };
  else if (!shipment.podUploaded) gap = { reason: 'Proof of delivery has not been received.', screen: 'Shipment detail' };
  else if (bill?.revenueInr == null) gap = { reason: 'The shipment has no complete client price.', screen: 'Audit → Client billing' };
  else if (!active) gap = { reason: voided ? 'The invoice was voided; draft another invoice.' : 'This shipment is not on an invoice.', screen: 'Audit → Client billing' };
  else if (active.status === 'draft') gap = { reason: 'The draft invoice needs a person’s approval.', screen: 'Audit → Client billing' };
  else if (!paid) gap = { reason: 'Payment has not been recorded in full.', screen: 'Audit → Payables & cash' };
  return { steps, ...(gap ? { gap } : {}) };
}
