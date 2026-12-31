// Documents made from a shipment (#389): a lorry receipt (consignment note), a delivery challan, shipping
// instructions for the carrier and a packing list, laid out for A4 and printed from the shipment's Documents tab.
// Every field comes from what the OS holds: the shipment's plan, its legs and references, the order lines it
// carries, the parties and places in master data, and the team's own details from settings. A field the OS does not
// hold is left blank on the page and listed beside it, never filled with a guess (rule 7). The document number is
// the OS's own (kind, shipment reference, version). Making one records DOCUMENT_GENERATED on the shipment.
import type { KernelEvent, LegPlan, ShipmentState } from './types';
import type { OrderLine } from './orders';
import type { FamilyId } from './eventfamily';

export type MadeKind = 'LR' | 'CHALLAN' | 'SI' | 'PACKING';
export const MADE_LABEL: Record<MadeKind, string> = { LR: 'Lorry receipt', CHALLAN: 'Delivery challan', SI: 'Shipping instructions', PACKING: 'Packing list' };
const PREFIX: Record<MadeKind, string> = { LR: 'LR', CHALLAN: 'DC', SI: 'SI', PACKING: 'PL' };

export interface TeamDetails {
  name: string;
  address: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
}
export const EMPTY_TEAM: TeamDetails = { name: '', address: '', gstin: '', pan: '', phone: '', email: '' };
export type DocMakeEvent =
  | { type: 'TEAM_DETAILS_SET'; details: TeamDetails }
  // forShipment: the shipment it was made from (a module event's own shipmentId names its area)
  | { type: 'DOCUMENT_GENERATED'; forShipment: string; kind: MadeKind; version: number; number: string; missing: string[] };

/** Security-pack family of each DocMakeEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DOC_MAKE_EVENT_FAMILY: Record<DocMakeEvent['type'], FamilyId> = {
  TEAM_DETAILS_SET: 'billing',
  DOCUMENT_GENERATED: 'shipments',
};

export interface MadeDoc {
  kind: MadeKind;
  version: number;
  number: string;
  missing: string[];
  by: string;
  at: number;
}
/** The team's details for documents, and the documents made, per shipment. */
export function projectDocMake(events: KernelEvent[]): { team: TeamDetails; teamSetBy?: string; made: Map<string, MadeDoc[]> } {
  let team = { ...EMPTY_TEAM };
  let teamSetBy: string | undefined;
  const made = new Map<string, MadeDoc[]>();
  for (const e of events) {
    if (e.type === 'TEAM_DETAILS_SET') {
      const d = e.details ?? EMPTY_TEAM;
      team = { name: clip(d.name), address: clip(d.address, 300), gstin: clip(d.gstin, 15).toUpperCase(), pan: clip(d.pan, 10).toUpperCase(), phone: clip(d.phone, 30), email: clip(d.email, 120) };
      teamSetBy = e.actor;
    } else if (e.type === 'DOCUMENT_GENERATED') {
      if (!(e.kind in MADE_LABEL) || !e.forShipment) continue;
      const list = made.get(e.forShipment) ?? [];
      if (list.some((d) => d.kind === e.kind && d.version === e.version)) continue;
      list.push({ kind: e.kind, version: e.version, number: e.number, missing: e.missing ?? [], by: e.actor, at: e.recordedAt });
      made.set(e.forShipment, list);
    }
  }
  return { team, teamSetBy, made };
}
const clip = (s: unknown, n = 120) => (typeof s === 'string' ? s.trim().slice(0, n) : '');

export type MadeQueue = 'blank' | 'complete' | MadeKind | 'all';
/** The documents made in one queue (#1962): printed with fields left blank, complete, one
 *  kind, or all, using the same kind and missing-fields facts each row states. A document
 *  with any field left blank is never in the complete queue. Order is kept. */
export function filterMadeDocs<T extends Pick<MadeDoc, 'kind' | 'missing'>>(docs: T[], queue: MadeQueue): T[] {
  if (queue === 'all') return docs;
  return docs.filter((d) => (queue === 'blank' ? d.missing.length > 0 : queue === 'complete' ? d.missing.length === 0 : d.kind === queue));
}

/** What the documents may use: names and places from master data, the order lines, the team, and the time now. */
export interface DocContext {
  team: TeamDetails;
  clientName: (id: string) => string | undefined;
  partyName: (id: string) => string | undefined;
  place: (id: string) => { name: string; code: string; country: string } | undefined;
  /** the order lines the shipment carries, with weights and volumes, where it came from planned orders */
  orderLines: (OrderLine & { po?: string })[];
  now: number;
  /** the version this document will be: one more than those made already */
  version: number;
}

export interface DocRow {
  label: string;
  /** null when the OS does not hold it: shown blank and listed as missing */
  value: string | null;
}
export interface MadeDocument {
  kind: MadeKind;
  title: string;
  number: string;
  version: number;
  date: string;
  from: DocRow[];
  to: DocRow[];
  rows: DocRow[];
  table: { columns: string[]; rows: (string | null)[][] } | null;
  totals: DocRow[];
  /** labels of the fields left blank */
  missing: string[];
  /** a line at the foot: what the document is, and simulated where it is */
  foot: string;
}

const dmy = (t: number) => new Date(t + 5.5 * 36e5).toISOString().slice(0, 10).split('-').reverse().join('-');
const kg = (v: number) => `${Math.round(v).toLocaleString('en-IN')} kg`;
const v = (x: unknown): string | null => (x == null || x === '' ? null : String(x));

function legFor(s: ShipmentState, kind: MadeKind): LegPlan | undefined {
  const legs = s.plan.legs;
  if (kind === 'SI') return legs.find((l) => l.mode === 'ocean') ?? legs.find((l) => l.mode === 'air') ?? legs[0];
  // a road document is for the road leg: the last one into the destination for a challan, the first otherwise
  const road = legs.filter((l) => l.mode === 'road');
  return kind === 'CHALLAN' ? (road[road.length - 1] ?? legs[legs.length - 1]) : (road[0] ?? legs[0]);
}
const pickupAt = (l: LegPlan | undefined) => l?.milestones[0]?.plannedAt;

/** Build one document from a shipment. Pure: the same shipment and context give the same page. */
export function makeDocument(kind: MadeKind, s: ShipmentState, c: DocContext, simulated: boolean): MadeDocument {
  const leg = legFor(s, kind);
  const client = c.clientName(s.plan.clientId) ?? null;
  const from = leg ? c.place(leg.from) : c.place(s.plan.origin);
  const to = leg ? c.place(leg.to) : c.place(s.plan.destination);
  const carrier = leg ? (c.partyName(leg.partyId) ?? null) : null;
  const ref = s.plan.refs;
  const number = `${PREFIX[kind]}-${s.plan.ref}-${c.version}`;
  const lines = s.plan.lines ?? [];
  const weightOf = (sku: string, po?: string) => c.orderLines.find((x) => x.sku === sku && (!po || !x.po || x.po === po));
  const team: DocRow[] = [
    { label: 'Issued by', value: v(c.team.name) },
    { label: 'Address', value: v(c.team.address) },
    { label: 'GSTIN', value: v(c.team.gstin) },
  ];
  const goods = {
    columns: kind === 'PACKING' ? ['Item', 'Description', 'Quantity', 'Weight', 'Volume', 'PO'] : ['Item', 'Description', 'Quantity', 'PO'],
    rows: lines.map((l) => {
      const o = weightOf(l.sku, l.po);
      return kind === 'PACKING'
        ? [l.sku, l.description, String(l.qty), o ? kg(o.weightKg) : null, o ? `${o.volumeCbm.toFixed(1)} cbm` : null, v(l.po ?? ref.PO)]
        : [l.sku, l.description, String(l.qty), v(l.po ?? ref.PO)];
    }),
  };
  const common = { kind, title: MADE_LABEL[kind], number, version: c.version, date: dmy(c.now) };
  let doc: Omit<MadeDocument, 'missing' | 'foot'>;
  if (kind === 'LR') {
    doc = {
      ...common,
      from: [{ label: 'Consignor', value: client }, { label: 'From', value: from ? `${from.name} (${from.code})` : null }],
      to: [{ label: 'Consignee', value: to ? `${to.name}${client ? `, for ${client}` : ''}` : null }, { label: 'To', value: to ? `${to.name} (${to.code})` : null }],
      rows: [
        ...team,
        { label: 'LR number', value: v(leg?.details.lr ?? ref.LR) },
        { label: 'Carrier', value: carrier },
        { label: 'Vehicle number', value: v(leg?.details.vehicle) },
        { label: 'Booking date', value: pickupAt(leg) ? dmy(pickupAt(leg)!) : null },
        { label: 'E-way bill', value: v(leg?.details.ewayBill ?? ref['E-way bill']) },
        { label: 'Freight terms', value: null },
        { label: 'Value of goods', value: null },
      ],
      table: lines.length ? goods : null,
      totals: [
        { label: 'Packages', value: s.plan.pieces ? String(s.plan.pieces) : null },
        { label: 'Actual weight', value: s.plan.weightKg ? kg(s.plan.weightKg) : null },
      ],
    };
  } else if (kind === 'CHALLAN') {
    doc = {
      ...common,
      from: [{ label: 'From', value: from ? `${from.name} (${from.code})` : null }, { label: 'Supplier', value: v(c.team.name) }],
      to: [{ label: 'Deliver to', value: to ? `${to.name} (${to.code})` : null }, { label: 'For', value: client }],
      rows: [
        { label: 'GSTIN of supplier', value: v(c.team.gstin) },
        { label: 'Challan number', value: number },
        { label: 'Our reference', value: s.plan.ref },
        { label: 'PO', value: v(ref.PO) },
        { label: 'Vehicle number', value: v(leg?.details.vehicle) },
        { label: 'E-way bill', value: v(leg?.details.ewayBill ?? ref['E-way bill']) },
        { label: 'Purpose of movement', value: null },
      ],
      table: lines.length ? goods : null,
      totals: [{ label: 'Packages', value: s.plan.pieces ? String(s.plan.pieces) : null }, { label: 'Weight', value: s.plan.weightKg ? kg(s.plan.weightKg) : null }],
    };
  } else if (kind === 'SI') {
    const ocean = leg?.mode === 'ocean';
    doc = {
      ...common,
      from: [{ label: 'Shipper', value: client }, { label: 'Place of receipt', value: c.place(s.plan.origin)?.name ?? null }],
      to: [{ label: 'Consignee', value: client ? `${client}, ${c.place(s.plan.destination)?.name ?? ''}`.replace(/, $/, '') : null }, { label: 'Notify party', value: null }],
      rows: [
        ...team,
        { label: 'To carrier', value: carrier },
        { label: ocean ? 'Port of loading' : 'Airport of departure', value: from ? `${from.name} (${from.code})` : null },
        { label: ocean ? 'Port of discharge' : 'Airport of destination', value: to ? `${to.name} (${to.code})` : null },
        ...(ocean
          ? [
              { label: 'Vessel and voyage', value: leg?.details.vessel ? `${leg.details.vessel}${leg.details.voyage ? ` ${leg.details.voyage}` : ''}` : null },
              { label: 'Container', value: v(leg?.details.container ?? ref.Container) },
              { label: 'Equipment', value: v(leg?.details.equipment) },
              { label: 'Booking (MBL)', value: v(ref.MBL) },
              { label: 'House bill (HBL)', value: v(ref.HBL) },
            ]
          : [
              { label: 'Flight', value: v(leg?.details.flight) },
              { label: 'Master air waybill', value: v(ref.MAWB) },
              { label: 'House air waybill', value: v(ref.HAWB) },
            ]),
        { label: 'Incoterm', value: v(s.plan.incoterm) },
        { label: 'PO', value: v(ref.PO) },
        { label: 'HS codes', value: null },
        { label: 'Freight payable at', value: null },
      ],
      table: lines.length ? goods : null,
      totals: [{ label: 'Packages', value: s.plan.pieces ? String(s.plan.pieces) : null }, { label: 'Gross weight', value: s.plan.weightKg ? kg(s.plan.weightKg) : null }],
    };
  } else {
    const known = goods.rows.filter((r) => r[3] != null);
    const lineKg = c.orderLines.length && known.length === goods.rows.length ? lines.reduce((a, l) => a + (weightOf(l.sku, l.po)?.weightKg ?? 0), 0) : null;
    doc = {
      ...common,
      from: [{ label: 'Shipper', value: client }, { label: 'From', value: c.place(s.plan.origin)?.name ?? null }],
      to: [{ label: 'Consignee', value: client ? `${client}, ${c.place(s.plan.destination)?.name ?? ''}`.replace(/, $/, '') : null }, { label: 'To', value: c.place(s.plan.destination)?.name ?? null }],
      rows: [...team, { label: 'Our reference', value: s.plan.ref }, { label: 'PO', value: v(ref.PO) }, { label: 'Container', value: v(ref.Container) }, { label: 'Marks and numbers', value: null }],
      table: lines.length ? goods : null,
      totals: [
        { label: 'Packages', value: s.plan.pieces ? String(s.plan.pieces) : null },
        { label: 'Gross weight', value: s.plan.weightKg ? kg(s.plan.weightKg) : null },
        { label: 'Weight of the lines', value: lineKg != null ? kg(lineKg) : null },
      ],
    };
  }
  const missing = [...doc.from, ...doc.to, ...doc.rows, ...doc.totals].filter((r) => r.value == null).map((r) => r.label);
  if (!lines.length) missing.push('Goods lines');
  else if (doc.table && kind === 'PACKING' && doc.table.rows.some((r) => r[3] == null)) missing.push('Weight and volume per line');
  return { ...doc, missing, foot: `${MADE_LABEL[kind]} ${number}, made by the OS from shipment ${s.plan.ref} on ${dmy(c.now)}.${simulated ? ' Practice data: this shipment is simulated, so this document is not valid for real goods.' : ''}` };
}
