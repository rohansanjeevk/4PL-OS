// Electronic trade documents, first slice (#1035): our own record of an ocean shipment's bill of lading, who holds it,
// the checks before it is issued, which arrivals still wait for a surrendered bill, and a data set laid out like the
// EU's eFTI common data set for a leg in the EU.
//
//   not a title     the record says what happened to a bill; it transfers no legal title. A real electronic bill is
//                   issued and transferred on an eBL platform the carrier accepts. Practice only for now (rule 6)
//   the fields      come from the shipment and its read documents, each with its source. A field nobody holds is
//                   listed as missing, never filled in (rule 7)
//   the holder      BL_ISSUED names the first one, BL_TRANSFERRED moves it. `projectBills` counts a transfer only when
//                   it names the holder at that moment, so two transfers written at once cannot both count; one that
//                   does not count stays visible as refused
//   the data set    a preparation file. It is not a certified eFTI platform, and no authority has to accept it
//
// What was checked, where and when is in `STANDARDS`, and shown on the screen.
import type { LegState, ShipmentPlan, ShipmentState } from './types';
import type { Doc, FieldKey, Mismatch } from './docs';
import type { Box } from './dnd';
import type { FamilyId } from './eventfamily';
import { FIELD_LABEL, mismatches, placeOf, readDocByRules } from './docs';
import { compareDocumentSet } from './exporter';
import { CLIENT, LOC } from './ref';
import { gateOut } from './audit';
import { hash } from './ids';

const D = 864e5;
export const NOT_TITLE = 'Our own record of what happened to the bill, not a legal transfer of title. That happens on an electronic bill of lading platform the carrier accepts, or with the paper original.';
export const NOT_CERTIFIED = 'Preparation file laid out like the eFTI common data set. Not a certified eFTI platform: authorities do not have to accept it.';

export interface Standard {
  id: 'dcsa' | 'efti';
  name: string;
  version: string;
  checked: string;
  sources: { label: string; url: string }[];
  /** what could not be read, so is not claimed */
  unverified: string;
}
/** Read on 22 December 2026, some pages through copies kept since October. Update the date with any change to a field name below. */
export const STANDARDS: Record<'dcsa' | 'efti', Standard> = {
  dcsa: {
    id: 'dcsa',
    name: 'DCSA Bill of Lading',
    version: '3 (3.0.4 is current)',
    checked: '2026-12-22',
    sources: [
      { label: 'DCSA Bill of Lading releases', url: 'https://reference.dcsa.org/content/standards/releases/bill-of-lading' },
      { label: 'DCSA shared field definitions 3.0.0', url: 'https://api.swaggerhub.com/domains/dcsaorg/DCSA_DOMAIN/3.0.0' },
      { label: 'DCSA booking and bill of lading technical guide', url: 'https://reference.dcsa.org/content/standards/guidelines/implementation-guides/implementing-booking-and-bill-of-lading' },
    ],
    unverified: 'The 3.0.4 specification is for DCSA members and was not read. The names come from DCSA’s shared definitions and its technical guide, so the layout of a 3.0.4 message is not claimed.',
  },
  efti: {
    id: 'efti',
    name: 'eFTI common data set',
    version: 'Delegated Regulation (EU) 2024/2024',
    checked: '2026-12-22',
    sources: [
      { label: 'European Commission: eFTI regulation', url: 'https://transport.ec.europa.eu/transport-themes/logistics-and-multimodal-transport/efti-regulation_en' },
      { label: 'Annex as sent to the Council, 12641/24 ADD 1 REV 1', url: 'https://data.consilium.europa.eu/doc/document/ST-12641-2024-ADD-1-REV-1/en/pdf' },
    ],
    unverified: 'The numbers come from the annex as sent to the Council; the Official Journal text could not be opened. Only some of the data set is covered, not the part each country asks for.',
  },
};

// ---------- the bill ----------
export type BillForm = 'paper' | 'electronic' | 'waybill';
export const FORM_LABEL: Record<BillForm, string> = { paper: 'Paper bill of lading', electronic: 'Electronic bill of lading', waybill: 'Sea waybill' };

export interface BillField {
  key: string;
  label: string;
  /** DCSA's name for it */
  dcsa: string;
  /** null when nobody holds it: listed as missing */
  value: string | null;
  source: string | null;
  /** why it is missing, when there is something to say */
  note?: string;
}
export type BillFieldQueue = 'missing' | 'held' | 'all';

/** The bill fields list queue filter (#2020, part of #564): missing is every field nobody holds yet (value
 *  null, as each row states), held is every field with a value, all is every field. The two queues partition
 *  the list, so filter and rows never disagree. */
export function filterBillFields<T extends Pick<BillField, 'value'>>(list: readonly T[], queue: BillFieldQueue): T[] {
  if (queue === 'all') return [...list];
  return list.filter((f) => (queue === 'missing') === (f.value == null));
}

export interface BillCheck {
  field: FieldKey;
  label: string;
  first: { source: string; value: string };
  second: { source: string; value: string };
  /** a person settled it on the Documents tab */
  settled: boolean;
}
export interface BillDraft {
  fields: BillField[];
  missing: string[];
  checks: BillCheck[];
  /** papers the checks could not use because none is attached */
  notCompared: string[];
  /** why it cannot be issued yet; empty when it can */
  blocked: string[];
}

type Decisions = Map<string, Mismatch['decided']>;
type Read = { value: string; source: string } | null;
const text = (x: unknown): string | null => (x == null || String(x).trim() === '' ? null : String(x).trim());
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
export const oceanLeg = (s: ShipmentState): LegState | undefined => s.legs.find((l) => l.mode === 'ocean');

/** A field from the papers in the order given, then the booking. A paper a person found wrong on this field is passed over. */
function read(docs: Doc[], decisions: Decisions, kinds: Doc['kind'][], key: FieldKey, booking: string | null): Read {
  for (const kind of kinds)
    for (const d of docs) {
      const v = d.kind === kind ? text(d.fields[key]?.value) : null;
      if (v && decisions.get(`${d.id}|${key}`)?.right !== 'booking') return { value: v, source: d.name };
    }
  return booking ? { value: booking, source: 'Booking' } : null;
}

const COMPARED: Doc['kind'][] = ['BL', 'INVOICE', 'PACKING_LIST'];
/** Differences between the bill, the invoice, the packing list and the booking, each value with where it was read. */
export function billChecks(s: ShipmentState, docs: Doc[], decisions: Decisions, kinds: Doc['kind'][] = COMPARED): BillCheck[] {
  const used = docs.filter((d) => kinds.includes(d.kind));
  const out: BillCheck[] = mismatches(s, used, decisions).map((m) => ({
    field: m.field,
    label: FIELD_LABEL[m.field],
    first: { source: m.docName, value: m.document },
    second: { source: m.against === 'booking' ? 'Booking' : m.against, value: m.booking },
    settled: !!m.decided,
  }));
  const pair = (field: string, a: string, b: string) => `${field}|${[a, b].sort().join('|')}`;
  const seen = new Set(out.map((c) => pair(c.field, c.first.source, c.second.source)));
  // a decision on either paper's value answers the difference between the two papers as well
  const decided = (name: string, field: FieldKey) => used.some((d) => d.name === name && decisions.has(`${d.id}|${field}`));
  for (const d of compareDocumentSet(used)) {
    if (seen.has(pair(d.field, d.first.document, d.second.document))) continue;
    out.push({
      field: d.field,
      label: FIELD_LABEL[d.field],
      first: { source: d.first.document, value: d.first.value },
      second: { source: d.second.document, value: d.second.value },
      settled: decided(d.first.document, d.field) || decided(d.second.document, d.field),
    });
  }
  return out;
}

/** The bill as the shipment and its papers give it. `form` and `toOrder` are a person's choice, not a guess. */
export function draftBill(s: ShipmentState, docs: Doc[], decisions: Decisions, form: BillForm, toOrder: boolean): BillDraft {
  const leg = oceanLeg(s);
  const papers: Doc['kind'][] = ['BL', 'INVOICE', 'PACKING_LIST'];
  const get = (key: FieldKey, booking: unknown, kinds = papers) => read(docs, decisions, kinds, key, text(booking));
  const port = (key: 'pol' | 'pod', booked: string | undefined): Read => {
    const r = get(key, booked ? LOC[booked]?.name ?? booked : null, ['BL']);
    if (!r) return null;
    const known = r.source === 'Booking' ? booked : placeOf(r.value);
    const at = known ? LOC[known] : undefined;
    return { value: at?.kind === 'port' ? `${at.name} (${at.code})` : r.value, source: r.source };
  };
  const booked = (v: unknown): Read => (text(v) ? { value: text(v)!, source: 'Booking' } : null);
  const kg = get('grossWeightKg', s.plan.weightKg || null);
  const loaded = leg?.milestones.find((m) => m.code === 'LOADED')?.act;
  const goods = (s.plan.lines ?? []).map((l) => l.description).filter(Boolean);
  const box = text(leg?.details.equipment);
  const f = (key: string, label: string, dcsa: string, r: Read, note?: string): BillField => ({ key, label, dcsa, value: r?.value ?? null, source: r?.source ?? null, ...(r || !note ? {} : { note }) });
  const chosen = (value: string): Read => ({ value, source: 'Chosen here' });
  const fields: BillField[] = [
    f('number', 'Bill number', 'transportDocumentReference', get('MBL', s.plan.refs.MBL, ['BL'])),
    f('type', 'Type', 'transportDocumentTypeCode', chosen(form === 'waybill' ? 'SWB (sea waybill)' : 'BOL (bill of lading)')),
    f('electronic', 'Electronic', 'isElectronic', chosen(form === 'electronic' ? 'true' : 'false')),
    f('toOrder', 'Made out to order', 'isToOrder', chosen(form !== 'waybill' && toOrder ? 'true' : 'false')),
    f('booking', 'Carrier booking', 'carrierBookingReference', booked(s.plan.refs.Booking)),
    f('shipper', 'Shipper', 'partyName, partyFunction OS', get('shipper', null)),
    f('consignee', 'Consignee', 'partyName, partyFunction CN', get('consignee', null)),
    f('notify', 'Notify party', 'partyName, partyFunction N1', null),
    f('vessel', 'Vessel', 'vesselName', booked(leg?.details.vessel)),
    f('voyage', 'Voyage', 'carrierExportVoyageNumber', booked(leg?.details.voyage)),
    f('pol', 'Port of loading', 'UNLocationCode, shipmentLocationTypeCode POL', port('pol', leg?.from)),
    f('pod', 'Port of discharge', 'UNLocationCode, shipmentLocationTypeCode POD', port('pod', leg?.to)),
    f('container', 'Container', 'equipmentReference', get('Container', leg?.details.container ?? s.plan.refs.Container)),
    f('boxType', 'Container type', 'ISOEquipmentCode', null, box ? `The booking says ${box}, which is not the ISO code` : undefined),
    f('seal', 'Seal', 'sealNumber', null),
    f('packages', 'Packages', 'numberOfPackages', get('pieces', s.plan.pieces || null)),
    f('weight', 'Gross weight', 'cargoGrossWeight, weightUnit KGM', kg && { ...kg, value: `${Number(kg.value).toLocaleString('en-IN')} kg` }),
    f('goods', 'Goods', 'descriptionOfGoods', goods.length ? { value: [...new Set(goods)].join(', '), source: 'Order lines' } : null),
    f('hs', 'HS codes', 'HSCode', get('hsCodes', null)),
    f('onBoard', 'Shipped on board', 'shippedOnBoardDate', loaded ? { value: isoDay(loaded), source: 'Recorded loading time' } : null, 'No actual loading time is recorded'),
    f('freight', 'Freight prepaid or collect', 'freightPaymentTermCode', null),
  ];
  const has = (key: string) => fields.some((x) => x.key === key && x.value != null);
  // the least our own record needs to mean anything; DCSA's own required fields were not checked
  const need: [string, string][] = [['number', 'a bill number'], ['shipper', 'the shipper'], ['pol', 'the port of loading'], ['pod', 'the port of discharge'], ['container', 'the container']];
  if (form === 'waybill' || !toOrder) need.push(['consignee', 'the consignee']);
  return {
    fields,
    missing: fields.filter((x) => x.value == null).map((x) => x.label),
    checks: billChecks(s, docs, decisions),
    notCompared: ([['BL', 'bill of lading'], ['INVOICE', 'invoice'], ['PACKING_LIST', 'packing list']] as const).filter(([kind]) => !docs.some((d) => d.kind === kind)).map(([, label]) => label),
    blocked: [...(leg ? [] : ['an ocean leg']), ...need.filter(([key]) => !has(key)).map(([, label]) => label)],
  };
}

// ---------- events and who holds it ----------
export interface IssuedBill {
  id: string;
  forShipment: string;
  form: BillForm;
  toOrder: boolean;
  /** the bill as issued: values, sources and gaps */
  fields: BillField[];
  /** the first holder; null for a sea waybill, which nobody has to hold */
  holder: string | null;
  /** differences still open when it was issued, and why a person went ahead */
  accepted?: { differences: string[]; reason: string };
  simulated: true;
}
export type ETradeEvent =
  | { type: 'BL_ISSUED'; bill: IssuedBill }
  | { type: 'BL_TRANSFERRED'; billId: string; from: string; to: string }
  | { type: 'BL_SURRENDERED'; billId: string; from: string; to: string }
  | { type: 'BL_TO_PAPER'; billId: string; from: string; reason: string };
type Step<T extends ETradeEvent['type']> = Extract<ETradeEvent, { type: T }>;

/** Security-pack family of each ETradeEvent (#487): a new type above does not type-check until it is mapped here. */
export const E_TRADE_EVENT_FAMILY: Record<ETradeEvent['type'], FamilyId> = {
  BL_ISSUED: 'shipments',
  BL_SURRENDERED: 'shipments',
  BL_TO_PAPER: 'shipments',
  BL_TRANSFERRED: 'shipments',
};

export interface BillStep {
  what: string;
  at: number;
  by: string;
}
export interface BillState extends IssuedBill {
  number: string;
  issuedAt: number;
  issuedBy: string;
  /** the holder now; null for a sea waybill, and once surrendered */
  holder: string | null;
  surrendered: { from: string; to: string; at: number } | null;
  history: BillStep[];
  /** steps on the log that did not count, with the reason */
  refused: BillStep[];
}
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const same = (a: string, b: string) => !!norm(a) && norm(a) === norm(b);
const fieldOf = (b: { fields: BillField[] }, key: string) => b.fields.find((x) => x.key === key)?.value ?? null;

/** Why a step on the bill cannot be taken, or null. The screen and the projection use the same rule. */
export function refuseStep(b: BillState | undefined, e: Exclude<ETradeEvent, Step<'BL_ISSUED'>>): string | null {
  if (!b) return 'No bill is recorded.';
  if (b.form === 'waybill') return 'A sea waybill cannot be transferred or surrendered: the consignee takes the goods without presenting it.';
  if (b.surrendered) return 'The bill was already surrendered.';
  if (!b.holder || !same(e.from, b.holder)) return `${e.from.trim() || 'Nobody'} does not hold this bill. ${b.holder} does.`;
  if (e.type === 'BL_TO_PAPER') return b.form === 'paper' ? 'It is already a paper bill.' : e.reason.trim() ? null : 'Say why it goes back to paper.';
  if (!e.to.trim()) return e.type === 'BL_TRANSFERRED' ? 'Say who receives the bill.' : 'Say who it was surrendered to.';
  if (e.type === 'BL_TRANSFERRED') {
    if (same(e.to, b.holder)) return `${b.holder} already holds it.`;
    const consignee = fieldOf(b, 'consignee');
    if (!b.toOrder && !(consignee && same(e.to, consignee))) return `The bill is not made out to order, so it can only go to its named consignee${consignee ? `, ${consignee}` : ''}.`;
  }
  return null;
}

type Ev = { type: string; recordedAt: number; actor: string; id?: string };
/** Every bill by shipment. One bill a shipment for now: a second issue is kept as refused. */
export function projectBills(events: readonly Ev[]): Map<string, BillState> {
  const byShipment = new Map<string, BillState>();
  const byId = new Map<string, BillState>();
  const log = events.filter((e) => e.type.startsWith('BL_')).sort((a, b) => a.recordedAt - b.recordedAt || String(a.id ?? '').localeCompare(String(b.id ?? '')));
  for (const e0 of log) {
    const e = e0 as Ev & ETradeEvent;
    const at = e.recordedAt;
    const by = e.actor;
    if (e.type === 'BL_ISSUED') {
      const b = e.bill;
      if (!b?.id || !b.forShipment || !Array.isArray(b.fields)) continue;
      const first = byShipment.get(b.forShipment);
      if (first) {
        first.refused.push({ what: 'Second issue: a bill is already recorded for this shipment', at, by });
        continue;
      }
      const state: BillState = {
        ...b,
        number: fieldOf(b, 'number') ?? '',
        issuedAt: at,
        issuedBy: by,
        surrendered: null,
        history: [{ what: b.holder ? `${FORM_LABEL[b.form]} issued to ${b.holder}` : `${FORM_LABEL[b.form]} issued`, at, by }],
        refused: [],
      };
      byShipment.set(b.forShipment, state);
      byId.set(b.id, state);
      continue;
    }
    if (e.type !== 'BL_TRANSFERRED' && e.type !== 'BL_SURRENDERED' && e.type !== 'BL_TO_PAPER') continue;
    const b = byId.get(e.billId);
    if (!b) continue;
    const no = refuseStep(b, e);
    const what = e.type === 'BL_TRANSFERRED' ? `Transferred from ${e.from} to ${e.to}` : e.type === 'BL_SURRENDERED' ? `Surrendered by ${e.from} to ${e.to}` : `Returned to paper, held by ${e.from}: ${e.reason}`;
    if (no) {
      b.refused.push({ what: `${what}. ${no}`, at, by });
      continue;
    }
    b.history.push({ what, at, by });
    if (e.type === 'BL_TRANSFERRED') b.holder = e.to.trim();
    else if (e.type === 'BL_TO_PAPER') b.form = 'paper';
    else {
      b.surrendered = { from: e.from, to: e.to, at };
      b.holder = null;
    }
  }
  return byShipment;
}

/** The issue event, or an error saying what stands in the way. */
export function issueEvent(s: ShipmentState, d: BillDraft, o: { form: BillForm; toOrder: boolean; holder: string; reason: string; canSimulate: boolean; existing?: BillState }): Step<'BL_ISSUED'> {
  if (!o.canSimulate) throw new Error('Bills of lading are practice only for now.');
  if (o.existing) throw new Error('A bill is already recorded for this shipment.');
  if (d.blocked.length) throw new Error(`Not ready to issue: the shipment and its papers do not give ${d.blocked.join(', ')}.`);
  const open = d.checks.filter((c) => !c.settled);
  if (open.length && !o.reason.trim()) throw new Error('Settle the differences, or say why the bill is issued with them.');
  if (o.form !== 'waybill' && !o.holder.trim()) throw new Error('Say who receives the bill first.');
  return {
    type: 'BL_ISSUED',
    bill: {
      id: `bl-${s.id}`,
      forShipment: s.id,
      form: o.form,
      toOrder: o.form !== 'waybill' && o.toOrder,
      fields: d.fields,
      holder: o.form === 'waybill' ? null : o.holder.trim(),
      ...(open.length ? { accepted: { differences: open.map((c) => `${c.label}: ${c.first.value} on ${c.first.source}, ${c.second.value} on ${c.second.source}`), reason: o.reason.trim() } } : {}),
      simulated: true,
    },
  };
}
/** A step event once it is allowed; throws the reason when it is not. */
export function stepEvent<E extends Exclude<ETradeEvent, Step<'BL_ISSUED'>>>(b: BillState | undefined, e: E): E {
  const no = refuseStep(b, e);
  if (no) throw new Error(no);
  return e;
}
/** The record key: the step's place in the history and what it says, so a double click writes one event and two different
 *  steps written at once are both kept, the later one as refused. */
export const billKey = (b: BillState | undefined, e: ETradeEvent) => (e.type === 'BL_ISSUED' ? e.bill.id : `${e.billId}:${b?.history.length ?? 0}:${hash(JSON.stringify(e)).slice(0, 8)}`);

// ---------- arrivals ----------
export type ArrivalState = 'held' | 'none' | 'surrendered' | 'waybill';
export const ARRIVAL_LABEL: Record<ArrivalState, string> = { held: 'Not surrendered', none: 'No bill recorded', surrendered: 'Surrendered', waybill: 'Sea waybill, none needed' };
export const ARRIVAL_DAYS = 14;
export interface ArrivalRow {
  shipmentId: string;
  ref: string;
  clientId: string;
  port: string;
  arrival: number;
  arrived: boolean;
  state: ArrivalState;
  bill?: BillState;
  /** the container's own clock (dnd.ts), the one definition of what it has cost and when it starts to */
  box?: Box;
}
/** Ocean containers at their discharge port, or due there within 14 days, that have not been collected (OTHER_DEFINITIONS.billSurrender in metrics.ts). */
export function arrivalBills(ships: Iterable<ShipmentState>, bills: Map<string, BillState>, boxes: readonly Box[], now: number): ArrivalRow[] {
  const clocks = new Map(boxes.filter((b) => !b.exporting).map((b) => [`${b.shipmentId}:${b.legSeq}`, b]));
  const out: ArrivalRow[] = [];
  for (const s of ships) {
    const leg = oceanLeg(s);
    if (!leg || s.actualDelivery) continue;
    const m = leg.milestones.find((x) => x.code === 'ARRIVED') ?? leg.milestones.find((x) => x.code === 'DISCHARGED');
    if (!m) continue;
    const arrived = m.act != null || leg.milestones.some((x) => x.code === 'DISCHARGED' && x.act != null);
    const arrival = m.act ?? m.est ?? m.plannedAt;
    if (!arrived && arrival > now + ARRIVAL_DAYS * D) continue;
    if (gateOut(s, leg.seq) != null) continue;
    const bill = bills.get(s.id);
    const box = clocks.get(`${s.id}:${leg.seq}`);
    out.push({ shipmentId: s.id, ref: s.plan.ref, clientId: s.plan.clientId, port: leg.to, arrival, arrived, state: !bill ? 'none' : bill.form === 'waybill' ? 'waybill' : bill.surrendered ? 'surrendered' : 'held', bill, box });
  }
  const rank: Record<ArrivalState, number> = { held: 0, none: 1, surrendered: 2, waybill: 2 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.arrival - b.arrival);
}
/** The queues the Bills at arrival list can be filtered to (#1900): waiting is every arrival
 *  whose bill is not surrendered or not recorded, in the same meaning the stat line counts;
 *  clear is surrendered or on a sea waybill, as the stat line counts. Filtering changes only
 *  what is shown; it never records or surrenders a bill. */
export type ArrivalQueue = 'waiting' | 'held' | 'none' | 'clear' | 'all';
export function filterArrivalBills<T extends { state: ArrivalState }>(rows: readonly T[], queue: ArrivalQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'waiting') return rows.filter((x) => x.state === 'held' || x.state === 'none');
  if (queue === 'clear') return rows.filter((x) => x.state === 'surrendered' || x.state === 'waybill');
  return rows.filter((x) => x.state === queue);
}

// ---------- the eFTI-style data set ----------
const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE'.split(' '));
/** Legs the regulation's modes cover here (road and air; no rail or barge legs exist yet) with an end in the EU. Sea is outside it. */
export const eftiLegs = (s: ShipmentState): LegState[] => s.legs.filter((l) => (l.mode === 'road' || l.mode === 'air') && [l.from, l.to].some((p) => EU.has(LOC[p]?.country ?? '')));

export interface EftiRow {
  id: string;
  /** what the element belongs to, and its name in the annex */
  object: string;
  name: string;
  value: string | number | null;
  unit?: string;
  source: string | null;
  note?: string;
}
/** The queues the EU freight data set element list can be filtered to (#2080, part of #564): needs
 *  attention is every element nobody holds yet (value null, as each row states and the missing list
 *  counts), noted is a missing element with the reason said, present is every element with a value,
 *  all is every element. Needs attention and present partition the list, so filter and rows never
 *  disagree. Filtering changes only what is shown; the preparation file stays the whole data set. */
export type EftiQueue = 'attention' | 'noted' | 'present' | 'all';
export function filterEftiRows<T extends Pick<EftiRow, 'value' | 'note'>>(list: readonly T[], queue: EftiQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'present') return list.filter((r) => r.value != null);
  if (queue === 'noted') return list.filter((r) => r.value == null && !!r.note);
  return list.filter((r) => r.value == null);
}
export interface EftiSet {
  ref: string;
  leg: number;
  mode: 'road' | 'air';
  from: string;
  to: string;
  rows: EftiRow[];
  present: number;
  missing: EftiRow[];
}
export function eftiDataSet(s: ShipmentState, leg: LegState, docs: Doc[], decisions: Decisions, partyName: (id: string) => string | undefined): EftiSet {
  const road = leg.mode === 'road';
  const kinds: Doc['kind'][] = road ? ['BL', 'AWB', 'INVOICE', 'PACKING_LIST'] : ['AWB', 'INVOICE', 'PACKING_LIST'];
  const get = (key: FieldKey, booking: unknown = null) => read(docs, decisions, kinds, key, text(booking));
  const booked = (v: unknown): Read => (text(v) ? { value: text(v)!, source: 'Booking' } : null);
  const from = LOC[leg.from];
  const taken = leg.milestones.find((m) => m.code === 'PICKED_UP' || m.code === 'RECEIVED');
  const delivered = leg.milestones.find((m) => m.code === 'DELIVERED');
  const stamp = (t: number | undefined): Read => (t == null ? null : { value: new Date(t).toISOString().slice(0, 19) + 'Z', source: 'Recorded time' });
  const planned = (t: number | undefined) => (t == null ? undefined : `Planned for ${isoDay(t)}; a plan is not an actual time`);
  const goods = [...new Set((s.plan.lines ?? []).map((l) => l.description).filter(Boolean))];
  const carrier = partyName(leg.partyId);
  const row = (id: string, object: string, name: string, r: Read, more: { unit?: string; note?: string; number?: boolean } = {}): EftiRow => ({
    id, object, name,
    value: r ? (more.number ? Number(r.value.replace(/,/g, '')) : r.value) : null,
    source: r?.source ?? null,
    ...(more.unit ? { unit: more.unit } : {}),
    ...(!r && more.note ? { note: more.note } : {}),
  });
  const rows: EftiRow[] = [
    row('eFTI51', 'Consignor', 'Name', get('shipper')),
    row('eFTI58', 'Consignor address', 'Country code', null, { note: 'The papers are not read for the consignor’s address' }),
    row('eFTI68', 'Consignee', 'Name', get('consignee')),
    row('eFTI87', 'Carrier', 'Name', carrier ? { value: carrier, source: 'Booking' } : null),
    row('eFTI170', 'Transport document', 'ID', road ? booked(leg.details.lr) : get('MAWB', s.plan.refs.MAWB)),
    row('eFTI39', 'Consignment', 'Carrier acceptance date', stamp(taken?.act), { note: planned(taken?.plannedAt) }),
    row('eFTI136', 'Carrier acceptance location', 'ID', from?.kind === 'port' ? { value: from.code, source: 'Master data' } : null, { note: 'No UN/LOCODE is held for this place' }),
    row('eFTI138', 'Carrier acceptance location', 'Name', from ? { value: from.name, source: 'Master data' } : null),
    row('eFTI194', 'Delivery location', 'Name', LOC[leg.to] ? { value: LOC[leg.to].name, source: 'Master data' } : null),
    row('eFTI188', 'Delivery event', 'Actual occurrence date time', stamp(delivered?.act), { note: planned(delivered?.plannedAt) ?? 'No delivery is recorded on this leg' }),
    row('eFTI699', 'Cargo', 'Goods description', goods.length ? { value: goods.join(', '), source: 'Order lines' } : null),
    row('eFTI47', 'Consignment', 'Packages quantity', get('pieces', s.plan.pieces || null), { number: true }),
    row('eFTI41', 'Consignment', 'Gross mass', get('grossWeightKg', s.plan.weightKg || null), { number: true, unit: 'KGM' }),
    row('eFTI232', 'Dangerous goods', 'UNDG ID', null, { note: 'The OS does not record whether the goods are dangerous: check, and add the UN number if they are' }),
    row('eFTI581', 'Main leg', 'Mode code', { value: road ? '3' : '4', source: road ? 'Road leg' : 'Air leg' }),
    row('eFTI618', 'Means of transport', 'ID', road ? booked(leg.details.vehicle) : null, { note: road ? 'No vehicle is recorded' : 'A flight number is not the aircraft’s registration' }),
    row('eFTI620', 'Means of transport', 'Registration country code', null, { note: 'Not recorded with the vehicle' }),
    ...(road && oceanLeg(s) ? [row('eFTI374', 'Transport equipment', 'ID', get('Container', s.plan.refs.Container))] : []),
  ];
  const missing = filterEftiRows(rows, 'attention');
  return { ref: s.plan.ref, leg: leg.seq, mode: road ? 'road' : 'air', from: from?.name ?? leg.from, to: LOC[leg.to]?.name ?? leg.to, rows, present: filterEftiRows(rows, 'present').length, missing };
}
/** The file to keep or hand on: it says first what it is not. */
export function eftiFile(d: EftiSet, now: number, simulated: boolean): string {
  const std = STANDARDS.efti;
  return JSON.stringify(
    {
      notice: NOT_CERTIFIED,
      ...(simulated ? { simulated: 'Practice data: this shipment is simulated.' } : {}),
      standard: { name: std.name, act: std.version, checked: std.checked, sources: std.sources.map((x) => x.url), unverified: std.unverified },
      prepared: new Date(now).toISOString(),
      shipment: d.ref,
      leg: { number: d.leg, mode: d.mode, from: d.from, to: d.to },
      present: filterEftiRows(d.rows, 'present').map(({ note: _, ...r }) => r),
      missing: d.missing.map((r) => ({ id: r.id, object: r.object, name: r.name, ...(r.note ? { note: r.note } : {}) })),
    },
    null,
    2,
  );
}

// ---------- practice papers ----------
/** A bill, an invoice and a packing list for a practice shipment, with one difference planted: the packing list is two packages short. */
export function practicePapers(s: { plan: ShipmentPlan }): Doc[] {
  const leg = s.plan.legs.find((l) => l.mode === 'ocean')!;
  const client = CLIENT[s.plan.clientId]?.name ?? 'Client';
  const exporting = LOC[s.plan.origin]?.country === 'IN';
  const shipper = exporting ? client : 'Practice Supplier Co.';
  const consignee = exporting ? 'Practice Import GmbH' : client;
  const parties = `Practice document, made up\nShipper: ${shipper}\nConsignee: ${consignee}`;
  const weight = `Gross weight: ${s.plan.weightKg} kg`;
  const { ref, refs, pieces } = s.plan;
  const papers: { name: string; kind: Doc['kind']; text: string }[] = [
    { name: `Practice bill of lading ${ref}`, kind: 'BL', text: `BILL OF LADING\n${parties}\nMBL No: ${refs.MBL ?? ''}\nPort of loading: ${LOC[leg.from]?.name}\nPort of discharge: ${LOC[leg.to]?.name}\n${refs.Container ? `Container: ${refs.Container}\n` : ''}No. of packages: ${pieces}\n${weight}\nHS code: 841810` },
    { name: `Practice invoice ${ref}`, kind: 'INVOICE', text: `COMMERCIAL INVOICE\n${parties}\nInvoice no: CI-${ref}\nHS code: 841810\nTotal invoice value: USD 48,200.00` },
    { name: `Practice packing list ${ref}`, kind: 'PACKING_LIST', text: `PACKING LIST\n${parties}\nNo. of packages: ${pieces - 2}\n${weight}` },
  ];
  return papers.map((p) => {
    const sha = hash(`doc:${p.text}`);
    return { id: `D${sha.slice(0, 10)}`, name: p.name, sha256: sha, ...readDocByRules(p.text, p.kind), kind: p.kind };
  });
}
