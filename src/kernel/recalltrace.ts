// Recall trace (#2339): where one recorded SKU lot went, so a person can see what a
// recall would touch before deciding anything.
//
//   confirmed      a line recorded with exactly the SKU and lot asked for
//   cannot rule    a line for the same SKU whose lot was not recorded, or cannot be
//   out            read as a lot id. Unknown is not cleared: it stays on the list
//   other lot      a line for the same SKU recorded with a different lot, counted apart
//
// A lot is never inferred from the SKU, dates, supplier or neighbouring lines. A
// shipment whose lines come from its orders is counted through those orders, never
// twice; only a shipment carrying its own lines and no linked order adds rows.
//
// Read-only advice: this records no recall, holds nothing, contacts no client or
// carrier and moves no money. What to hold, return or tell a client is a person's
// decision. Practice figures in the sandbox are simulated.
import type { OrderState } from './orders';
import { recordedLotId } from './stock';
import type { ShipmentState } from './types';

export type RecallState = 'waiting' | 'in transit' | 'delivered' | 'cancelled';
export type RecallFinding = 'confirmed' | 'cannot rule out';

export interface RecallRow {
  key: string;
  source: 'order' | 'shipment';
  orderId?: string;
  orderRef?: string;
  shipmentId?: string;
  shipmentRef?: string;
  clientId: string;
  origin: string;
  destination: string;
  state: RecallState;
  qty: number;
  lotId: string | null; // null = not recorded or unreadable, never a guess
  finding: RecallFinding;
}

export interface RecallTrace {
  sku: string;
  lotId: string;
  queryValid: boolean;
  confirmed: RecallRow[];
  cannotRuleOut: RecallRow[];
  confirmedQty: number;
  cannotRuleOutQty: number;
  byState: Record<RecallState, number>; // confirmed quantity in each state
  clients: number; // distinct clients on confirmed rows
  destinations: number; // distinct destinations on confirmed rows
  otherLotLines: number;
  otherLotQty: number;
  unreadableLines: number; // same-SKU lines whose quantity cannot be read
}

export interface RecordedLot {
  sku: string;
  lotId: string;
  lines: number;
  qty: number;
}

const orderState = (o: OrderState): RecallState =>
  o.status === 'Delivered' ? 'delivered' : o.status === 'In transit' ? 'in transit' : o.status === 'Cancelled' ? 'cancelled' : 'waiting';
const shipmentState = (s: ShipmentState): RecallState =>
  s.actualDelivery ? 'delivered' : s.legs.some((l) => l.milestones.some((m) => m.act != null)) ? 'in transit' : 'waiting';
const stateRank: Record<RecallState, number> = { waiting: 0, 'in transit': 1, delivered: 2, cancelled: 3 };
const rowOrder = (a: RecallRow, b: RecallRow) =>
  stateRank[a.state] - stateRank[b.state] || a.destination.localeCompare(b.destination) || a.clientId.localeCompare(b.clientId) || (a.orderRef ?? a.shipmentRef ?? '').localeCompare(b.orderRef ?? b.shipmentRef ?? '');
const readableQty = (qty: unknown): qty is number => typeof qty === 'number' && Number.isFinite(qty) && qty > 0;

/** Every SKU + lot actually recorded on an order or a shipment's own lines, for picking one to trace. */
export function recordedLots(orders: Iterable<OrderState>, shipments: Iterable<ShipmentState>): RecordedLot[] {
  const by = new Map<string, RecordedLot>();
  const add = (sku: string, lot: unknown, qty: unknown) => {
    const lotId = recordedLotId(lot);
    if (!sku?.trim() || !lotId || !readableQty(qty)) return;
    const key = `${sku.trim()}|${lotId}`;
    const row = by.get(key) ?? { sku: sku.trim(), lotId, lines: 0, qty: 0 };
    row.lines++;
    row.qty += qty;
    by.set(key, row);
  };
  const linked = new Set<string>();
  for (const o of orders) {
    if (o.shipmentId && o.status !== 'Cancelled') linked.add(o.shipmentId);
    if (o.status === 'Cancelled') continue;
    for (const l of o.lines) add(l.sku, l.lotId, l.qty);
  }
  for (const s of shipments) if (!linked.has(s.id)) for (const l of s.plan.lines ?? []) add(l.sku, l.lotId, l.qty);
  return [...by.values()].sort((a, b) => a.sku.localeCompare(b.sku) || a.lotId.localeCompare(b.lotId));
}

/** Where one recorded SKU lot went. Exact SKU and lot only; unknown lots cannot be ruled out. */
export function recallTrace(orders: Iterable<OrderState>, shipments: Iterable<ShipmentState>, sku: string, lotId: string): RecallTrace {
  const wantSku = typeof sku === 'string' ? sku.trim() : '';
  const wantLot = recordedLotId(lotId);
  const out: RecallTrace = {
    sku: wantSku,
    lotId: wantLot ?? '',
    queryValid: !!wantSku && !!wantLot,
    confirmed: [],
    cannotRuleOut: [],
    confirmedQty: 0,
    cannotRuleOutQty: 0,
    byState: { waiting: 0, 'in transit': 0, delivered: 0, cancelled: 0 },
    clients: 0,
    destinations: 0,
    otherLotLines: 0,
    otherLotQty: 0,
    unreadableLines: 0,
  };
  if (!out.queryValid) return out;
  const add = (row: Omit<RecallRow, 'finding' | 'lotId'>, lot: unknown, qty: unknown) => {
    if (!readableQty(qty)) {
      out.unreadableLines++;
      return;
    }
    const recorded = recordedLotId(lot);
    if (recorded && recorded !== wantLot) {
      out.otherLotLines++;
      out.otherLotQty += qty;
      return;
    }
    const full: RecallRow = { ...row, qty, lotId: recorded ?? null, finding: recorded ? 'confirmed' : 'cannot rule out' };
    if (recorded) {
      out.confirmed.push(full);
      out.confirmedQty += qty;
      out.byState[full.state] += qty;
    } else {
      out.cannotRuleOut.push(full);
      out.cannotRuleOutQty += qty;
    }
  };
  const orderList = [...orders];
  const linked = new Set(orderList.filter((o) => o.shipmentId && o.status !== 'Cancelled').map((o) => o.shipmentId!));
  for (const o of orderList)
    o.lines.forEach((l, i) => {
      if (l.sku?.trim() !== wantSku) return;
      add({ key: `order:${o.id}:${i}`, source: 'order', orderId: o.id, orderRef: o.ref, shipmentId: o.shipmentId, clientId: o.clientId, origin: o.origin, destination: o.destination, state: orderState(o), qty: 0 }, l.lotId, l.qty);
    });
  for (const s of shipments) {
    if (linked.has(s.id)) continue; // counted through its orders, never twice
    (s.plan.lines ?? []).forEach((l, i) => {
      if (l.sku?.trim() !== wantSku) return;
      add({ key: `shipment:${s.id}:${i}`, source: 'shipment', shipmentId: s.id, shipmentRef: s.plan.ref, clientId: s.plan.clientId, origin: s.plan.origin, destination: l.site ?? s.plan.destination, state: shipmentState(s), qty: 0 }, l.lotId, l.qty);
    });
  }
  out.confirmed.sort(rowOrder);
  out.cannotRuleOut.sort(rowOrder);
  out.clients = new Set(out.confirmed.map((r) => r.clientId)).size;
  out.destinations = new Set(out.confirmed.map((r) => r.destination)).size;
  return out;
}

/** The internal trace file: confirmed and cannot-rule-out lines, labelled internal. Never a client document. */
export function recallTraceCsv(trace: RecallTrace, simulated: boolean): string {
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const row = (r: RecallRow) =>
    [r.finding, trace.sku, r.lotId ?? 'not recorded', r.orderRef ?? '', r.shipmentRef ?? '', r.clientId, r.origin, r.destination, r.state, r.qty].map(cell).join(',');
  return [
    `# Internal recall trace${simulated ? ' (simulated)' : ''}: ${trace.sku} lot ${trace.lotId}. Read-only advice; nothing held, recalled or contacted. Not for clients.`,
    'finding,sku,lot,order,shipment,client,origin,destination,state,units',
    ...trace.confirmed.map(row),
    ...trace.cannotRuleOut.map(row),
    '',
  ].join('\n');
}
