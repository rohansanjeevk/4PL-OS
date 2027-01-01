// Customs readiness (#1186): the Customs desk's everyday work. For every import still on its way it asks whether the
// papers customs will want are here and agree, how long is left, who holds what is missing and what being late could cost.
//
//   pure            `customsReadiness` takes the shipments, their read documents and the time, and returns rows; it writes
//                   nothing, needs no AI and runs the same in the page and in the worker
//   requirements    `DOC_RULES`. Each is either from a law or official notice, with its page and the date it was read, or
//                   marked as a practice rule. A rule for one place is never stated for another
//   differences     the checks before a bill is issued (etrade.ts), so the same difference reads the same everywhere
//   certificate     asked for only where the duty table has a lower rate for these goods from this origin. It is needed
//                   to claim that rate, not to clear the goods, and the row says so
//   asked           CUSTOMS_ASKED is a person saying they sent the message. Nothing here sends one
//   never           files with an authority, chooses a classification, or sends anything. Codes from the tariff's words
//                   are suggestions for a person or the broker. A draft to a client is marked as one
import type { LegState, ShipmentState } from './types';
import type { Doc, DocKind, Mismatch } from './docs';
import type { Box } from './dnd';
import type { DutyTable } from './landed';
import type { TariffSchedule } from './tariff';
import { DOC_LABEL, readDocByRules, sameParty } from './docs';
import { hasUnresolvedHs } from './docEvidence';
import { billChecks, type BillCheck, type BillState } from './etrade';
import { countryCode } from './compliance';
import { prepareDeclaration } from './customsfiling';
import { suggestHs, type HsSuggestion } from './exporter';
import { conv } from './audit';
import { measure } from './freetime';
import { dayStart } from './docks';
import { importLegOf, territory } from './importleg';
import { CLIENT, LOC, PARTY } from './ref';
import { D, H, hash } from './ids';
import { askedFor, remindAt, type Answered, type AskedState, type CustomsReadyEvent, type Holder } from './customsasked';
import { dateFormat } from './intl';
export { answersIn, askedFor, CUSTOMS_READY_EVENT_FAMILY, PRACTICE_DAY, projectAsked } from './customsasked';
export type { Answered, Asked, AskedState, CustomsReadyEvent, Holder } from './customsasked';

// ---------- what is needed, and where that comes from ----------
export interface Source {
  label: string;
  url: string;
  /** the day the page was read */
  read: string;
}
export type Basis = { kind: 'official'; source: Source } | { kind: 'practice' };
const READ = '2026-12-23';
export const SOURCES = {
  ftp: { label: 'India, Foreign Trade Policy 2023, paragraph 2.06', url: 'https://content.dgft.gov.in/Website/Chapter_2_Revised_FTP_v1.2.2.pdf', read: READ },
  cfr: { label: 'United States, 19 CFR 142.3(a)', url: 'https://www.ecfr.gov/current/title-19/chapter-I/part-142/subpart-A/section-142.3', read: READ },
  origin: { label: 'India, rules of origin under trade agreements (CAROTAR 2020), rule 3', url: 'https://bangalorecustoms.gov.in/wp-content/uploads/2024/02/CAROTAR-221023-1.pdf', read: READ },
  sea: { label: 'India, Nhava Sheva Customs public notice 29/2024 on late bills of entry', url: 'https://jawaharcustoms.gov.in/pdf/PN-2024/PN-29-2024.pdf', read: READ },
  entry: { label: 'India, Bengaluru Customs public notice 12/2021 on when to file a bill of entry', url: 'https://bangalorecustoms.gov.in/wp-content/uploads/2023/12/air_pn_12_2021.pdf', read: READ },
} satisfies Record<string, Source>;
const official = (source: Source): Basis => ({ kind: 'official', source });
const PRACTICE: Basis = { kind: 'practice' };
export const basisText = (b: Basis) => (b.kind === 'official' ? `${b.source.label}, read ${b.source.read}` : 'Practice rule, not a quoted law');

export type Need = 'transport' | 'invoice' | 'packing';
/** The papers asked for by where the goods enter. A place not listed gets the same three as practice rules. */
export const DOC_RULES: Record<string, Record<Need, Basis>> = {
  IN: { transport: official(SOURCES.ftp), invoice: official(SOURCES.ftp), packing: official(SOURCES.ftp) },
  US: { transport: PRACTICE, invoice: official(SOURCES.cfr), packing: official(SOURCES.cfr) },
};
const ANYWHERE: Record<Need, Basis> = { transport: PRACTICE, invoice: PRACTICE, packing: PRACTICE };

/** The leg that brings the goods into the customs territory they are going to; undefined when nothing is imported. */
export const importLeg = (s: ShipmentState): LegState | undefined => importLegOf(s.legs, s.plan.destination);

/** Imports into India by sea from these may be filed until the end of the day of arrival (the notices in SOURCES.sea and SOURCES.entry). */
const SAME_DAY = new Set(['BD', 'MV', 'MM', 'PK', 'LK']);
/** When the papers have to be in hand. India's filing time is the official one; elsewhere it is the arrival, a practice rule. */
export function papersDue(leg: LegState, arrival: number): { at: number; why: string; basis: Basis } {
  if (LOC[leg.to]?.country !== 'IN') return { at: arrival, why: 'before it arrives', basis: PRACTICE };
  const day = dayStart(leg.to, arrival);
  const basis = official(leg.mode === 'air' ? SOURCES.entry : SOURCES.sea);
  const sameDay = leg.mode === 'air' || SAME_DAY.has(LOC[leg.from]?.country ?? '');
  return sameDay
    ? { at: dayStart(leg.to, day + D + 2 * H), why: 'the bill of entry is due by the end of the day it arrives', basis }
    : { at: day, why: 'the bill of entry is due by the end of the day before it arrives', basis };
}
/**
 * Whether the bill or air waybill can be expected yet. A line issues a bill once the goods are on board, so asking before
 * the ship sails only annoys: it counts as missing a tenth of the passage after it left, or should have. A practice rule.
 */
export function transportDue(leg: LegState, now: number): boolean {
  return now >= transportDueAt(leg);
}
/** From when the transport document is expected: at once when departure or arrival is not known. */
export function transportDueAt(leg: LegState): number {
  const left = leg.milestones.find((m) => m.code === 'DEPARTED');
  const arrive = leg.milestones.find((m) => m.code === 'ARRIVED');
  if (!left || !arrive) return -Infinity;
  return (left.act ?? left.est ?? left.plannedAt) + (leg.mode === 'ocean' ? (arrive.plannedAt - left.plannedAt) / 10 : 0);
}

// ---------- the answer ----------
export interface Gap {
  id: string;
  kind: 'none' | 'missing' | 'field' | 'differs' | 'bill' | 'certificate';
  title: string;
  /** why it matters, or where each value was read */
  detail: string;
  basis: Basis;
  holder: Holder;
  /** the goods can clear without it */
  optional?: boolean;
  /** what the message asks for */
  ask: string;
  /** for a difference: each value and the papers that say it */
  values?: { value: string; by: string[] }[];
}
export interface LateCost {
  loInr: number;
  hiInr: number;
  loDays: number;
  hiDays: number;
  freeDays: number;
  /** the terms are the sandbox's sample, not a contract's */
  sample: boolean;
}
export interface ChaseDraft {
  /** the same gaps with the same holder give the same id, so nothing is drafted twice */
  id: string;
  shipmentId: string;
  holder: Holder;
  gaps: string[];
  subject: string;
  body: string;
  /** asked before with no answer: when, so the desk can tell a reminder from a first request */
  reminds?: number;
}
/** A request nobody needs to act on yet: waiting for its answer, or its answer waits in Intake. */
export interface Waiting {
  ask: AskedState;
  remindAt: number;
  promised?: number;
  /** the answer, waiting in Intake */
  itemId?: string;
}
export interface ReadyRow {
  shipmentId: string;
  ref: string;
  clientId: string;
  mode: 'ocean' | 'air';
  from: string;
  port: string;
  arrival: number;
  /** the carrier's estimate, or only the plan */
  arrivalFrom: 'estimate' | 'plan';
  due: { at: number; why: string; basis: Basis };
  /** until `due`; negative once it has passed */
  daysLeft: number;
  gaps: Gap[];
  /** no required gap is open */
  ready: boolean;
  /** what could not be judged, in words */
  unchecked: string[];
  suggestions: HsSuggestion[];
  late: LateCost | null;
  drafts: ChaseDraft[];
  waiting: Waiting[];
}

/** The queues the Customs papers list can be narrowed to; needs attention and ready partition the imports. */
export type ReadyRowQueue = 'attention' | 'none' | 'waiting' | 'ready' | 'all';
export function filterReadyRows<T extends { ready: boolean; gaps: readonly { kind: Gap['kind'] }[]; waiting: readonly unknown[] }>(rows: readonly T[], queue: ReadyRowQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => {
    if (queue === 'ready') return r.ready;
    if (queue === 'attention') return !r.ready;
    if (queue === 'none') return r.gaps.some((g) => g.kind === 'none');
    return r.waiting.length > 0;
  });
}
export interface ReadyInput {
  ships: Iterable<ShipmentState>;
  docs: Map<string, Doc[]>;
  decisions: Map<string, Mismatch['decided']>;
  now: number;
  live: boolean;
  /** our bill of lading record; leave out where it is not kept */
  bills?: Map<string, BillState>;
  /** the containers and their terms, for the cost of being late */
  boxes?: readonly Box[];
  duty?: DutyTable;
  tariff?: TariffSchedule | null;
  withinDays?: number;
  /** what people asked for, and the answers that came: without them every gap counts as not asked for */
  asked?: Map<string, AskedState[]>;
  answers?: readonly Answered[];
}

export const READY_DAYS = 21;
/** How late the papers are assumed to come, in days after arrival, for the cost range. An assumption, said on the screen. */
export const LATE_DAYS = { lo: 3, hi: 10 };

/** Demurrage if the container waits in the port until papers come `LATE_DAYS` after it arrives (OTHER_DEFINITIONS.customsLate). */
export function lateCost(arrival: number, box: Box | undefined): LateCost | null {
  const rate = box?.terms.demurrage;
  if (!box || !rate) return null;
  const at = (days: number) => conv(measure(arrival, arrival + days * D, rate).amount * box.units, rate.ccy, 'INR');
  return { loInr: at(LATE_DAYS.lo), hiInr: at(LATE_DAYS.hi), loDays: LATE_DAYS.lo, hiDays: LATE_DAYS.hi, freeDays: rate.freeDays, sample: box.terms.source === 'default' };
}

const sentence = (x: string) => x[0].toUpperCase() + x.slice(1);
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const local = (t: number, place: string) => dateFormat('en-GB', { timeZone: LOC[place]?.tz ?? 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(t);

function supplierOf(s: ShipmentState, docs: Doc[]): Holder {
  const named = docs.map((d) => d.fields.shipper?.value.trim()).find(Boolean);
  const client = CLIENT[s.plan.clientId]?.name;
  if (named) return { role: 'supplier', name: named, client: !!client && sameParty(named, client) };
  // the client is the shipper on exports from India and the consignee on imports (docs.ts reads it the same way)
  const exporting = LOC[s.plan.origin]?.country === 'IN';
  return exporting && client ? { role: 'supplier', name: client, client: true } : { role: 'supplier', name: null, client: false };
}

const notYet = (k: DocKind) => (k === 'BL' ? 'The bill of lading is not expected yet: the line issues it after the ship sails.' : 'The air waybill is not expected yet: the flight has not left.');
function heldBill(s: ShipmentState, bill: BillState | undefined): Gap[] {
  if (!bill?.holder || bill.surrendered) return [];
  const client = CLIENT[s.plan.clientId]?.name;
  return [{ id: `bill:${bill.id}`, kind: 'bill', title: 'Bill of lading not surrendered', detail: `Our record says ${bill.holder} holds it. The port usually will not release the container without it.`, basis: PRACTICE, holder: { role: 'bill holder', name: bill.holder, client: !!client && sameParty(bill.holder, client) }, ask: `Please surrender bill of lading ${bill.number} to the carrier, and tell us when it is done.` }];
}

type Checked = Omit<ReadyInput, 'ships'>;
function gapsOf(s: ShipmentState, leg: LegState, docs: Doc[], o: Checked): { gaps: Gap[]; unchecked: string[] } {
  const into = territory(leg.to) ?? '';
  const rules = DOC_RULES[into] ?? ANYWHERE;
  const supplier = supplierOf(s, docs);
  const carrier: Holder = { role: 'carrier', name: PARTY[leg.partyId]?.name ?? null, client: false };
  const has = (...kinds: DocKind[]) => docs.some((d) => kinds.includes(d.kind));
  const gaps: Gap[] = [];
  const unchecked: string[] = [];
  const missing = (need: Need, kind: DocKind, holder: Holder, detail: string) =>
    gaps.push({ id: `missing:${kind}`, kind: 'missing', title: `${DOC_LABEL[kind]} not here`, detail, basis: rules[need], holder, ask: `Please send the ${DOC_LABEL[kind].toLowerCase()}.` });

  const transport: DocKind = leg.mode === 'air' ? 'AWB' : 'BL';
  const expected = transportDue(leg, o.now);
  const bill = o.bills?.get(s.id);
  if (!docs.length) {
    // nothing at all is one question, not three
    const needs = ['commercial invoice', 'packing list', ...(expected ? [DOC_LABEL[transport].toLowerCase()] : [])];
    gaps.push({ id: 'none', kind: 'none', title: 'No papers on record yet', detail: `Customs will want the ${list(needs)}.`, basis: rules.invoice, holder: supplier, ask: `Please send the ${list(needs)}.` });
    if (!expected) unchecked.push(notYet(transport));
    return { gaps: [...gaps, ...heldBill(s, bill)], unchecked };
  }
  if (!has(transport) && !expected) unchecked.push(notYet(transport));
  else if (!has(transport)) missing('transport', transport, carrier, 'Customs and the broker identify the goods by it.');
  if (!has('INVOICE')) missing('invoice', 'INVOICE', supplier, 'The declared value and the duty start from it.');
  if (!has('PACKING_LIST')) {
    // India accepts one combined paper; an invoice that states packages and weight may be one, which a person can see
    const combined = into === 'IN' && docs.some((d) => d.kind === 'INVOICE' && d.fields.pieces && d.fields.grossWeightKg);
    if (combined) unchecked.push('No separate packing list. The invoice states packages and weight, so it may be a combined one: check it.');
    else missing('packing', 'PACKING_LIST', supplier, into === 'US' ? 'Asked for where appropriate; it says what is in each package.' : 'It says what is in each package, for an examination.');
  }

  if (has('INVOICE')) {
    for (const what of prepareDeclaration(s, docs).missing) {
      if (what.startsWith('a customs system')) continue;
      gaps.push({ id: `field:${what}`, kind: 'field', title: `${sentence(what.replace(/^the /, ''))} not on the papers`, detail: 'The declaration prepared for the broker needs it, and it is not filled in for you.', basis: PRACTICE, holder: supplier, ask: what.startsWith('HS codes') ? 'Please send the HS code of each item as you declared it, and what it is based on.' : `Please send papers that state ${what}.` });
    }
    if (hasUnresolvedHs(docs)) gaps.push({ id: 'field:hs-unread', kind: 'field', title: 'HS codes could not be read in full', detail: 'Check the original paper before anybody relies on the list.', basis: PRACTICE, holder: supplier, ask: 'Please send a clear copy that lists every HS code in full.' });
  }

  // one gap for each field, with every value and who says it: two papers and the booking disagreeing is one question
  const differ = new Map<string, BillCheck[]>();
  for (const c of billChecks(s, docs, o.decisions, ['BL', 'AWB', 'INVOICE', 'PACKING_LIST'])) if (!c.settled) differ.set(c.field, [...(differ.get(c.field) ?? []), c]);
  for (const [field, checks] of differ) {
    const said = new Map<string, string[]>();
    for (const x of checks.flatMap((c) => [c.first, c.second])) said.set(x.value, [...new Set([...(said.get(x.value) ?? []), x.source])]);
    const papers = docs.filter((d) => [...said.values()].flat().includes(d.name));
    // the supplier's papers come first: the bill is written from them
    const holder = papers.some((d) => d.kind === 'INVOICE' || d.kind === 'PACKING_LIST') ? supplier : carrier;
    const values = [...said].map(([value, by]) => ({ value, by }));
    const label = checks[0].label;
    const outside = (x: string) => (x === 'Booking' ? 'our booking' : x);
    gaps.push({
      id: `differs:${field}:${hash(values.map((v) => `${v.value}=${[...v.by].sort().join('+')}`).sort().join('|'))}`,
      kind: 'differs',
      title: `${label}: the papers differ`,
      detail: `${values.map((v) => `${v.value} on ${list(v.by.map((x) => (x === 'Booking' ? 'the booking' : x)))}`).join('; ')}.`,
      basis: PRACTICE,
      holder,
      ask: `${label}: ${values.map((v) => `${list(v.by.map(outside))} ${v.by.length > 1 ? 'say' : 'says'} ${v.value}`).join('; ')}. ${field === 'hsCodes' ? 'Please say which code you declared and what it is based on.' : 'Please confirm which is right, and send a corrected paper if yours is not.'}`,
      values,
    });
  }

  gaps.push(...heldBill(s, bill));

  // a certificate of origin, where it would lower the duty
  const certificate = docs.find((d) => d.kind === 'COO');
  const stated = docs.find((d) => d.kind !== 'COO' && d.fields.origin);
  const statedCode = stated ? countryCode(stated.fields.origin!.value) : null;
  if (certificate?.fields.origin && statedCode) {
    const onCert = countryCode(certificate.fields.origin.value);
    if (onCert && onCert !== statedCode) gaps.push({ id: `differs:origin:${certificate.id}:${stated!.id}`, kind: 'differs', title: 'Country of origin: the papers differ', detail: `${certificate.fields.origin.value} on ${certificate.name}; ${stated!.fields.origin!.value} on ${stated!.name}.`, basis: PRACTICE, holder: supplier, ask: `Country of origin: ${certificate.name} says ${certificate.fields.origin.value}, ${stated!.name} says ${stated!.fields.origin!.value}. Please confirm which is right.` });
  } else if (!certificate && into === 'IN') {
    const hs = [...new Set(docs.flatMap((d) => (d.fields.hsCodes?.value ?? '').split(/[,\s]+/).filter(Boolean)))];
    const origin = statedCode ?? LOC[s.plan.origin]?.country ?? '';
    if (!o.duty?.preferential || (o.live && o.duty.simulated)) unchecked.push('No duty table with trade agreements is connected, so a certificate of origin was not considered.');
    else if (!hs.length) unchecked.push('Without an HS code nobody can say whether a certificate of origin would lower the duty.');
    else
      for (const code of hs) {
        const normal = o.duty.rate(code, 'IN');
        const lower = o.duty.preferential(code, 'IN', origin);
        if (!normal || !lower || lower.bcd >= normal.bcd) continue;
        const pct = (x: number) => `${Math.round(x * 10000) / 100}%`;
        gaps.push({ id: 'missing:COO', kind: 'certificate', title: 'Certificate of origin not here', detail: `Needed only to claim the lower basic duty for HS ${code}: ${pct(lower.bcd)} instead of ${pct(normal.bcd)} under ${lower.agreement}.${statedCode ? '' : ' The origin is taken from where it ships, not from a paper.'} The goods can clear without it at the normal rate.`, basis: official(SOURCES.origin), holder: supplier, optional: true, ask: 'Please send the certificate of origin, if the goods qualify for one.' });
        break;
      }
  }
  return { gaps, unchecked };
}

/** a paper a person replaced (#460) no longer speaks for the shipment */
const docsOf = (s: ShipmentState, o: Checked) => (o.docs.get(s.id) ?? []).filter((d) => !d.hsReview);
/** What is open on one import, whether or not it has arrived. */
export function openGaps(s: ShipmentState, o: Checked): Gap[] {
  const leg = importLeg(s);
  return leg ? gapsOf(s, leg, docsOf(s, o), o).gaps : [];
}

/**
 * One message per holder. It names the papers and the date, and never a cost, a client's terms or a code of our choosing.
 * What was asked for waits for its answer; once that is overdue, the same points come back as one reminder.
 */
function draftsOf(s: ShipmentState, leg: LegState, gaps: Gap[], due: number, o: ReadyInput): { drafts: ChaseDraft[]; waiting: Waiting[] } {
  const now = o.now;
  const asked = o.asked?.get(s.id) ?? [];
  const waiting = new Map<string, Waiting>();
  const by = new Map<string, { who: string; gaps: Gap[]; asks: AskedState[] }>();
  for (const g of gaps) {
    const ask = askedFor(g.id, asked);
    const came = ask && [...(o.answers ?? [])].filter((x) => x.askId === ask.id);
    const here = came?.find((x) => x.pending && x.promised == null);
    const promised = came?.map((x) => x.promised).find((x) => x != null);
    const until = ask && remindAt(ask, due, o.live, promised);
    if (ask && (here || now < until!)) {
      waiting.set(ask.id, { ask, remindAt: until!, ...(promised ? { promised } : {}), ...(here ? { itemId: here.itemId } : {}) });
      continue;
    }
    const who = `${g.holder.role}|${g.holder.name ?? ''}`;
    const k = `${who}|${ask ? 'again' : 'first'}`;
    const x = by.get(k) ?? { who, gaps: [], asks: [] };
    by.set(k, { who, gaps: [...x.gaps, g], asks: ask ? [...x.asks, ask] : [] });
  }
  const refs = list([s.plan.ref, ...(s.plan.refs.PO ? [/^PO/i.test(s.plan.refs.PO) ? s.plan.refs.PO : `PO ${s.plan.refs.PO}`] : []), ...(leg.mode === 'ocean' && s.plan.refs.MBL ? [`bill ${s.plan.refs.MBL}`] : []), ...(leg.mode === 'air' && s.plan.refs.MAWB ? [`air waybill ${s.plan.refs.MAWB}`] : [])]);
  // the last whole day before the papers are due
  const by_ = due - 1 > now ? `by ${local(due - 1, leg.to)}` : 'today: they are already due';
  const drafts = [...by.values()].map(({ who, gaps: gs, asks }) => {
    const holder = gs[0].holder;
    const last = asks.length ? Math.max(...asks.map((a) => a.at)) : undefined;
    const times = asked.filter((a) => gs.some((g) => a.gaps.includes(g.id))).length;
    return {
      id: `cr-${s.id}-${hash([who, ...gs.map((g) => g.id).sort()].join('|'))}${times ? `-r${times}` : ''}`,
      shipmentId: s.id,
      holder,
      gaps: gs.map((g) => g.id),
      subject: `${last != null ? 'Reminder: p' : 'P'}apers for customs: ${s.plan.ref}`,
      body: `Hello${holder.name ? ` ${holder.name}` : ''},\n\n${last != null ? `We wrote on ${local(last, leg.to)} and still need the following.` : 'For the shipment below'}${last != null ? ' For the shipment below' : ''} we need your help ${by_}, so that it can clear customs at ${LOC[leg.to]?.name ?? leg.to}.\n\n${gs.map((g) => `- ${g.ask}`).join('\n')}\n\nReferences: ${refs}\nFrom ${LOC[leg.from]?.name ?? leg.from} to ${LOC[leg.to]?.name ?? leg.to}\n\nThank you.`,
      ...(last != null ? { reminds: last } : {}),
    };
  });
  return { drafts, waiting: [...waiting.values()] };
}

/** Every import due within the window, those with a required gap first, then the least time left. */
export function customsReadiness(o: ReadyInput): ReadyRow[] {
  const boxes = new Map((o.boxes ?? []).filter((b) => !b.exporting).map((b) => [`${b.shipmentId}:${b.legSeq}`, b]));
  const rows: ReadyRow[] = [];
  for (const s of o.ships) {
    const leg = importLeg(s);
    if (!leg || s.actualDelivery) continue;
    // still on its way: once it has arrived, the exception rules and the free-time clock take over
    if (leg.milestones.some((m) => (m.code === 'ARRIVED' || m.code === 'DISCHARGED' || m.code === 'CUSTOMS_CLEARED') && m.act != null)) continue;
    const m = leg.milestones.find((x) => x.code === 'ARRIVED');
    if (!m) continue;
    const arrival = m.est ?? m.plannedAt;
    if (arrival > o.now + (o.withinDays ?? READY_DAYS) * D) continue;
    const docs = docsOf(s, o);
    const { gaps, unchecked } = gapsOf(s, leg, docs, o);
    const due = papersDue(leg, arrival);
    const noCode = !docs.some((d) => d.fields.hsCodes);
    const suggestions = noCode && o.tariff && territory(leg.to) === 'IN' ? [...new Set((s.plan.lines ?? []).map((l) => l.description))].flatMap((x) => suggestHs(x, o.tariff!).slice(0, 2)).slice(0, 4) : [];
    rows.push({
      shipmentId: s.id,
      ref: s.plan.ref,
      clientId: s.plan.clientId,
      mode: leg.mode as 'ocean' | 'air',
      from: leg.from,
      port: leg.to,
      arrival,
      arrivalFrom: m.est != null ? 'estimate' : 'plan',
      due,
      daysLeft: (due.at - o.now) / D,
      gaps,
      ready: gaps.every((g) => g.optional),
      unchecked,
      suggestions,
      late: gaps.some((g) => !g.optional) ? lateCost(arrival, boxes.get(`${s.id}:${leg.seq}`)) : null,
      ...draftsOf(s, leg, gaps, due.at, o),
    });
  }
  return rows.sort((a, b) => Number(a.ready) - Number(b.ready) || a.daysLeft - b.daysLeft || a.ref.localeCompare(b.ref));
}

// ---------- asked ----------
export const askedEvent = (d: ChaseDraft): CustomsReadyEvent => ({ type: 'CUSTOMS_ASKED', asked: { id: d.id, forShipment: d.shipmentId, holder: d.holder, gaps: d.gaps, subject: d.subject, body: d.body.slice(0, 4000) } });

// ---------- practice papers ----------
/** For the Academy's practice import from the UAE: a bill, an invoice and a packing list that is three packages short, and no certificate of origin. */
export function practiceImportPapers(s: { plan: ShipmentState['plan'] }): Doc[] {
  const leg = s.plan.legs.find((l) => l.mode === 'ocean')!;
  const { ref, refs, pieces, weightKg } = s.plan;
  const parties = `Practice document, made up\nShipper: Practice Supplier FZE\nConsignee: ${CLIENT[s.plan.clientId]?.name ?? 'Client'}`;
  const weight = `Gross weight: ${weightKg} kg`;
  const papers: [string, DocKind, string][] = [
    ['bill of lading', 'BL', `BILL OF LADING\n${parties}\nMBL No: ${refs.MBL ?? ''}\nPort of loading: ${LOC[leg.from]?.name}\nPort of discharge: ${LOC[leg.to]?.name}\nNo. of packages: ${pieces}\n${weight}\nHS code: 841810`],
    ['invoice', 'INVOICE', `COMMERCIAL INVOICE\n${parties}\nInvoice no: CI-${ref}\nCountry of origin: United Arab Emirates\nHS code: 841810\nTotal invoice value: USD 48,200.00`],
    ['packing list', 'PACKING_LIST', `PACKING LIST\n${parties}\nNo. of packages: ${pieces - 3}\n${weight}`],
  ];
  return papers.map(([name, kind, text]) => {
    const sha = hash(`doc:${text}`);
    return { id: `D${sha.slice(0, 10)}`, name: `Practice ${name} ${ref}`, sha256: sha, ...readDocByRules(text, kind), kind };
  });
}
