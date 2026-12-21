// Carton and pallet labels, and counting pieces at each hand-over (#390). Every piece a shipment carries gets a label
// with a QR code: the shipment, the order it belongs to and "piece n of N". At pickup and at delivery someone scans the
// labels (phone camera, a photo, a hand scanner that types, or typed codes); the count is checked against the pieces
// expected and recorded as PIECES_COUNTED on the shipment. A count with pieces missing raises a PIECES_SHORT exception,
// which a later full count at the same hand-over clears. The pieces expected come from the shipment's order lines,
// split into packages the way the load planner splits them (kernel/loading.ts piecesOf), or, for a shipment not
// built from orders, from the number of pieces on its booking.
import { piecesOf } from './loading';
import type { ProductMaster } from './product';
import type { Order } from './orders';
import type { RuleHit } from './rules';
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';

export type Handover = 'pickup' | 'delivery';
export const HANDOVER_LABEL: Record<Handover, string> = { pickup: 'Pickup', delivery: 'Delivery' };

export interface PieceLabel {
  /** what the QR code holds: 4PL1/<shipment id>/<order id or ->/<n>/<N> */
  code: string;
  shipmentId: string;
  shipmentRef: string;
  orderId: string | null;
  po: string | null;
  sku: string | null;
  description: string | null;
  kind: string | null; // carton, pallet, drum pallet...
  kg: number | null;
  n: number;
  of: number;
  destination: string;
}
export type CartonEvent = {
  type: 'PIECES_COUNTED';
  forShipment: string;
  at: Handover;
  expected: number;
  counted: number;
  /** codes of expected pieces not scanned */
  missing: string[];
  /** codes scanned that are not this shipment's pieces */
  extra: string[];
  note?: string;
};

/** Security-pack family of each CartonEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CARTON_EVENT_FAMILY: Record<CartonEvent['type'], FamilyId> = {
  PIECES_COUNTED: 'shipments',
};

const MAX_LABELS = 2000;
const clean = (s: string) => s.replace(/\//g, '-');
export const labelCode = (shipmentId: string, orderId: string | null, n: number, of: number) => `4PL1/${clean(shipmentId)}/${orderId ? clean(orderId) : '-'}/${n}/${of}`;

/** Read a scanned code. Anything not in the 4PL1 form, or with impossible numbers, is not ours: null. */
export function parseLabel(text: string): { shipmentId: string; orderId: string | null; n: number; of: number } | null {
  const m = /^4PL1\/([^/\s]+)\/([^/\s]+)\/(\d{1,5})\/(\d{1,5})$/.exec(text.trim());
  if (!m) return null;
  const n = Number(m[3]);
  const of = Number(m[4]);
  if (n < 1 || of < 1 || n > of) return null;
  return { shipmentId: m[1], orderId: m[2] === '-' ? null : m[2], n, of };
}

/** The labels for a shipment: one per package of each order it carries, numbered within the order; or, with no
 * orders, one per piece on the booking. Capped so a mistyped quantity cannot print thousands of sheets. */
export function labelsFor(s: ShipmentState, orders: Pick<Order, 'id' | 'ref' | 'lines' | 'destination'>[], master?: ProductMaster): { labels: PieceLabel[]; source: 'orders' | 'booking' | 'none'; capped: boolean } {
  const base = { shipmentId: s.id, shipmentRef: s.plan.ref || s.id, destination: s.plan.destination };
  if (orders.length) {
    const out: PieceLabel[] = [];
    for (const o of orders) {
      const groups = piecesOf([o], master);
      const of = groups.reduce((a, g) => a + g.n, 0);
      let n = 0;
      for (const g of groups)
        for (let i = 0; i < g.n; i++) {
          n++;
          out.push({ ...base, code: labelCode(s.id, o.id, n, of), orderId: o.id, po: o.ref, sku: g.sku, description: g.description, kind: g.pack.kind, kg: Math.round(g.kgEach * 10) / 10, n, of, destination: o.destination || s.plan.destination });
        }
    }
    return { labels: out.slice(0, MAX_LABELS), source: 'orders', capped: out.length > MAX_LABELS };
  }
  const of = Math.floor(s.plan.pieces ?? 0);
  if (of < 1) return { labels: [], source: 'none', capped: false };
  const n = Math.min(of, MAX_LABELS);
  const po = s.plan.refs.PO ?? null;
  return {
    labels: Array.from({ length: n }, (_, i) => ({ ...base, code: labelCode(s.id, null, i + 1, of), orderId: null, po, sku: null, description: null, kind: null, kg: s.plan.weightKg ? Math.round((s.plan.weightKg / of) * 10) / 10 : null, n: i + 1, of })),
    source: 'booking',
    capped: of > MAX_LABELS,
  };
}

export interface Count {
  expected: number;
  /** distinct expected pieces scanned */
  counted: number;
  missing: PieceLabel[];
  /** codes that are not this shipment's pieces: another shipment's label, or not one of ours */
  extra: { code: string; why: string }[];
  /** the same label scanned more than once: counted once */
  repeats: number;
}
/** Check scanned codes against the pieces expected. Order of scanning does not matter; a repeat counts once. */
export function countScan(labels: PieceLabel[], scanned: string[]): Count {
  const want = new Map(labels.map((l) => [l.code, l]));
  const got = new Set<string>();
  const extra = new Map<string, string>();
  let repeats = 0;
  for (const raw of scanned) {
    const code = raw.trim();
    if (!code) continue;
    if (want.has(code)) {
      if (got.has(code)) repeats++;
      else got.add(code);
      continue;
    }
    if (extra.has(code)) {
      repeats++;
      continue;
    }
    const p = parseLabel(code);
    const why = !p ? 'not a 4PL OS label' : p.shipmentId !== clean(labels[0]?.shipmentId ?? '') ? 'belongs to another shipment' : 'not a piece of this shipment as planned now';
    extra.set(code, why);
  }
  return { expected: labels.length, counted: got.size, missing: labels.filter((l) => !got.has(l.code)), extra: [...extra].map(([code, why]) => ({ code, why })), repeats };
}

export interface CountRecord {
  at: Handover;
  expected: number;
  counted: number;
  missing: string[];
  extra: string[];
  note?: string;
  by: string;
  when: number;
  id: string;
}
/** Every count recorded, per shipment, oldest first. */
export function projectCounts(events: KernelEvent[]): Map<string, CountRecord[]> {
  const out = new Map<string, CountRecord[]>();
  for (const e of events) {
    if (e.type !== 'PIECES_COUNTED' || !e.forShipment || (e.at !== 'pickup' && e.at !== 'delivery')) continue;
    const list = out.get(e.forShipment) ?? [];
    list.push({ at: e.at, expected: Math.max(0, e.expected | 0), counted: Math.max(0, e.counted | 0), missing: (e.missing ?? []).slice(0, MAX_LABELS), extra: (e.extra ?? []).slice(0, 200), note: e.note, by: e.actor, when: e.recordedAt, id: e.id });
    out.set(e.forShipment, list);
  }
  for (const l of out.values()) l.sort((a, b) => a.when - b.when);
  return out;
}
/** The latest count at each hand-over. */
export function latestCounts(list: CountRecord[] | undefined): Partial<Record<Handover, CountRecord>> {
  const out: Partial<Record<Handover, CountRecord>> = {};
  for (const c of list ?? []) out[c.at] = c;
  return out;
}

/** An open PIECES_SHORT exception for every shipment whose latest count at a hand-over is short. Pieces lost between
 * a full pickup and a short delivery are the costly case, so a short delivery is high; a short pickup is medium. */
export function cartonHits(ships: Map<string, ShipmentState>, counts: Map<string, CountRecord[]>): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  for (const [sid, list] of counts) {
    if (!ships.has(sid)) continue;
    const last = latestCounts(list);
    const short = (['delivery', 'pickup'] as const).map((h) => last[h]).filter((c): c is CountRecord => !!c && c.missing.length > 0);
    if (!short.length) continue;
    const c = short[0];
    const fullPickup = last.pickup && last.pickup.missing.length === 0;
    out.push({
      shipmentId: sid,
      rule: 'PIECES_SHORT',
      hit: {
        legSeq: 0,
        openedAt: c.when,
        severity: c.at === 'delivery' ? 'high' : 'medium',
        title: `${c.missing.length} piece${c.missing.length === 1 ? '' : 's'} missing at ${c.at}`,
        detail: `${c.counted} of ${c.expected} pieces scanned at ${c.at}${c.at === 'delivery' && fullPickup ? ', after all were scanned at pickup' : ''}. Missing: ${c.missing.slice(0, 6).map(pieceName).join(', ')}${c.missing.length > 6 ? ` and ${c.missing.length - 6} more` : ''}.`,
      },
    });
  }
  return out;
}
/** "piece 3 of 12" from a code (numbered within its order, when the shipment carries orders). */
export function pieceName(code: string): string {
  const p = parseLabel(code);
  return p ? `piece ${p.n} of ${p.of}` : code;
}
