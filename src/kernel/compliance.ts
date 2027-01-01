// (The clearance event names its shipment in `sid`: `shipmentId` is a base field of every event.)
// Trade compliance (#125): may this shipment move, could it pay less duty, and are its Indian road papers in order.
//
//   screening     every party on the shipment (the client, the carriers of its legs, and the shipper and consignee
//                 read from its documents) is compared with a denied-party list behind a seam (sources.denied).
//                 A name matches when its words, less company suffixes, are the list entry's words or nearly so.
//                 A match is a possible match for a person to judge, never a finding: the shipment is on hold until
//                 an admin clears each match with a reason. The built-in list holds made-up names for the sandbox;
//                 live shipments are not screened against it and the screen says no list is connected (rule 7)
//   origin        a certificate of origin on the shipment names the country of origin. Where the duty table has a
//                 lower basic duty for that origin under a trade agreement, the saving is the duty at the normal
//                 rate less the duty at the preferential rate on the same assessable value: an estimate. Without
//                 a certificate the goods do not qualify; if the shipping origin would, that is shown as a
//                 possibility, not a saving
//   road papers   for road legs inside India: an e-way bill number, not expired, and valid until the truck is
//                 expected; and where a commercial invoice is attached, an e-invoice reference (IRN) on it
import type { KernelEvent, ShipmentState } from './types';
import type { Doc } from './docs';
import type { DutyTable, Landed } from './landed';
import { dutyOn } from './landed';
import { CLIENT, LOC, PARTY } from './ref';
import type { FamilyId } from './eventfamily';

export interface DeniedEntry {
  id: string;
  name: string;
  list: string; // which list it is on
  country?: string;
}
export interface DeniedList {
  id: string;
  label: string;
  simulated: boolean;
  entries: DeniedEntry[];
}
/** Made-up names for the sandbox. Not a sanctions list. */
export const sampleDeniedList: DeniedList = {
  id: 'sample-denied',
  label: 'Sample denied-party list (made-up names, not a real list)',
  simulated: true,
  entries: [
    { id: 'sd1', name: 'Meridian Crest Trading FZE', list: 'Sample list A', country: 'AE' },
    { id: 'sd2', name: 'Volkhov Industrial Supply', list: 'Sample list A' },
    { id: 'sd3', name: 'Harbour Lantern Shipping Co', list: 'Sample list B', country: 'SG' },
    { id: 'sd4', name: 'Tavish & Rowe Components', list: 'Sample list B' },
  ],
};

const SUFFIX = new Set(['ltd', 'limited', 'llc', 'inc', 'co', 'company', 'corp', 'corporation', 'gmbh', 'bv', 'fze', 'fzco', 'pvt', 'private', 'plc', 'sa', 'ag', 'the', 'and']);
export const nameWords = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !SUFFIX.has(w));
/** 1 when the words are the same set; the shared share otherwise. Order and company suffixes do not matter. */
export function nameMatch(a: string, b: string): number {
  const x = new Set(nameWords(a)),
    y = new Set(nameWords(b));
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.max(x.size, y.size);
}
export const MATCH_AT = 0.75;

export interface Hit {
  key: string; // role|name|entry id: what a clearance refers to
  role: string;
  name: string;
  entry: DeniedEntry;
  score: number;
  cleared?: { by: string; at: number; reason: string };
}
export type ComplianceEvent = { type: 'COMPLIANCE_CLEARED'; sid: string; key: string; reason: string };

/** Security-pack family of each ComplianceEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const COMPLIANCE_EVENT_FAMILY: Record<ComplianceEvent['type'], FamilyId> = {
  COMPLIANCE_CLEARED: 'reference',
};

type Ev<T extends ComplianceEvent['type']> = Extract<KernelEvent, { type: T }>;
export type Clearances = Map<string, { by: string; at: number; reason: string }>;
export function projectClearances(events: KernelEvent[]): Clearances {
  const m: Clearances = new Map();
  for (const e of events)
    if (e.type === 'COMPLIANCE_CLEARED') {
      const x = e as Ev<'COMPLIANCE_CLEARED'>;
      if (x.reason.trim()) m.set(`${x.sid}|${x.key}`, { by: e.actor, at: e.recordedAt, reason: x.reason.trim() });
    }
  return m;
}

export interface Screening {
  state: 'no list' | 'clear' | 'hold' | 'cleared';
  screened: { role: string; name: string }[];
  hits: Hit[];
}
export function partiesOf(s: ShipmentState, docs: Doc[]): { role: string; name: string }[] {
  const out: { role: string; name: string }[] = [];
  const add = (role: string, name?: string) => {
    const n = name?.trim();
    if (n && !out.some((x) => x.role === role && x.name.toLowerCase() === n.toLowerCase())) out.push({ role, name: n });
  };
  add('Client', CLIENT[s.plan.clientId]?.name);
  for (const l of s.legs) add('Carrier', PARTY[l.partyId]?.name);
  for (const d of docs) {
    add('Shipper', d.fields.shipper?.value);
    add('Consignee', d.fields.consignee?.value);
  }
  return out;
}
export function screen(s: ShipmentState, docs: Doc[], list: DeniedList, cleared: Clearances, opts: { live: boolean }): Screening {
  const screened = partiesOf(s, docs);
  if (opts.live && list.simulated) return { state: 'no list', screened, hits: [] };
  const hits: Hit[] = [];
  for (const p of screened)
    for (const e of list.entries) {
      const score = nameMatch(p.name, e.name);
      if (score < MATCH_AT) continue;
      const key = `${p.role}|${p.name.toLowerCase()}|${e.id}`;
      hits.push({ key, role: p.role, name: p.name, entry: e, score, cleared: cleared.get(`${s.id}|${key}`) });
    }
  return { state: !hits.length ? 'clear' : hits.every((h) => h.cleared) ? 'cleared' : 'hold', screened, hits };
}

const COUNTRY: Record<string, string> = { india: 'IN', 'united arab emirates': 'AE', uae: 'AE', singapore: 'SG', china: 'CN', 'peoples republic of china': 'CN', germany: 'DE', netherlands: 'NL', 'united states': 'US', usa: 'US', 'united states of america': 'US' };
export const countryCode = (text: string): string | null => {
  const t = text.trim();
  if (/^[A-Z]{2}$/.test(t)) return t;
  return COUNTRY[t.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()] ?? null;
};
export interface OriginCheck {
  certificate: string | null; // the document's name
  origin: string | null; // country code on the certificate
  agreement: string | null;
  qualifies: boolean; // a certificate from a country with a lower rate
  mfnBcd: number | null;
  prefBcd: number | null;
  savingInr: number | null; // estimate; null until the assessable value is known
  note: string | null;
}
/** Whether the shipment could pay a lower basic duty, and what that would save on its assessable value. */
export function originCheck(s: ShipmentState, docs: Doc[], landed: Landed, table: DutyTable): OriginCheck {
  const coo = docs.find((d) => d.kind === 'COO' && d.fields.origin) ?? docs.find((d) => d.kind === 'COO');
  const origin = coo?.fields.origin ? countryCode(coo.fields.origin.value) : null;
  const none: OriginCheck = { certificate: coo?.name ?? null, origin, agreement: null, qualifies: false, mfnBcd: landed.rate?.bcd ?? null, prefBcd: null, savingInr: null, note: null };
  if (!landed.importInto || !landed.rate || !table.preferential) return none;
  const shipFrom = LOC[s.plan.origin]?.country ?? '';
  const pref = table.preferential(landed.rate.hs, landed.importInto, origin ?? shipFrom);
  if (!pref || pref.bcd >= landed.rate.bcd) return { ...none, note: coo && !origin ? 'The certificate’s country of origin could not be read.' : null };
  const savingInr = landed.assessableInr != null ? dutyOn(landed.assessableInr, landed.rate).totalInr - dutyOn(landed.assessableInr, { ...landed.rate, bcd: pref.bcd }).totalInr : null;
  if (origin) return { ...none, agreement: pref.agreement, qualifies: true, prefBcd: pref.bcd, savingInr };
  return { ...none, agreement: pref.agreement, prefBcd: pref.bcd, savingInr, note: `Shipped from ${shipFrom}: with a certificate of origin these goods could claim the lower rate. Without one they do not qualify.` };
}

export interface RoadIssue {
  legSeq: number;
  issue: string;
}
/** E-way bill and e-invoice checks for road legs inside India that have not finished. */
export function roadPapers(s: ShipmentState, docs: Doc[], now: number): RoadIssue[] {
  const out: RoadIssue[] = [];
  let indianRoad = false;
  for (const l of s.legs) {
    if (l.mode !== 'road' || LOC[l.from]?.country !== 'IN' || LOC[l.to]?.country !== 'IN') continue;
    indianRoad = true;
    if (l.status === 'done') continue;
    const bill = l.details.ewayBill;
    const exp = Number(l.details.ewayExpiresAt) || null;
    const end = l.milestones[l.milestones.length - 1];
    const eta = end?.est ?? end?.plannedAt;
    if (!bill) out.push({ legSeq: l.seq, issue: 'No e-way bill number on the leg.' });
    else if (exp && exp < now) out.push({ legSeq: l.seq, issue: `E-way bill ${bill} has expired.` });
    else if (exp && eta && exp < eta) out.push({ legSeq: l.seq, issue: `E-way bill ${bill} expires before the truck is expected: extend it.` });
  }
  const inv = docs.find((d) => d.kind === 'INVOICE');
  if (indianRoad && inv && LOC[s.plan.origin]?.country === 'IN' && !inv.fields.irn) out.push({ legSeq: 0, issue: `No e-invoice reference (IRN) was read on ${inv.name}.` });
  return out;
}

export interface ShipCompliance {
  screening: Screening;
  origin: OriginCheck;
  road: RoadIssue[];
  held: boolean;
}
export function complianceOf(s: ShipmentState, docs: Doc[], landed: Landed, table: DutyTable, list: DeniedList, cleared: Clearances, now: number, opts: { live: boolean }): ShipCompliance {
  const screening = screen(s, docs, list, cleared, opts);
  return { screening, origin: originCheck(s, docs, landed, table), road: roadPapers(s, docs, now), held: screening.state === 'hold' };
}

/** Compliance queues (#1874): a row sits in a queue by the same held, road and origin meanings the
 *  screen shows. Needs action is a hold, road papers to fix, or a lower duty rate that still needs
 *  a certificate of origin; a shipment already qualifying, or with its matches cleared and nothing
 *  else open, is not needs action. The narrower queues overlap on purpose. */
export type ComplianceQueue = 'attention' | 'held' | 'road' | 'duty' | 'cleared' | 'all';
export function filterComplianceRows<T extends { c: { held: boolean; origin: Pick<OriginCheck, 'agreement' | 'qualifies'>; road: readonly unknown[]; screening: { hits: readonly unknown[] } } }>(
  rows: readonly T[],
  queue: ComplianceQueue,
): T[] {
  switch (queue) {
    case 'held': return rows.filter((r) => r.c.held);
    case 'road': return rows.filter((r) => r.c.road.length > 0);
    case 'duty': return rows.filter((r) => !!r.c.origin.agreement);
    case 'cleared': return rows.filter((r) => !r.c.held && r.c.screening.hits.length > 0);
    case 'attention': return rows.filter((r) => r.c.held || r.c.road.length > 0 || (!!r.c.origin.agreement && !r.c.origin.qualifies));
    case 'all': return [...rows];
  }
}
