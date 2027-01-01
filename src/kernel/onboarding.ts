// Carrier and supplier onboarding (#130): the documents a partner must keep in date, the block that follows
// when one lapses, the checklist for a new partner, and how suppliers perform on inbound orders.
//
//   documents     per carrier or supplier: insurance, licences and certificates, each with an expiry date,
//                 entered by a person. A document within 30 days of expiry is a warning
//   block         a carrier with an expired document cannot be sent a tender or awarded a lane: refused in
//                 code, for people and for the autopilot alike. An admin can lift the block with a reason,
//                 for at most 30 days; the lift ends early if a further document expires after it was given.
//                 A document that was never entered blocks nothing: it shows as missing on the checklist
//   checklist     for a carrier: insurance and an operating licence in date, a contract or rate card on file
//                 (read from the rate cards), and the steps a person ticks (bank details verified, contacts
//                 for operations and escalation, status feed agreed). For a supplier: a quality or export
//                 certificate in date, and the steps a person ticks
//   supplier      orders carry no supplier name yet, so a supplier is the place a client's orders ship from
//                 (client and origin), which a person can name. Handed over on time: the first planned step
//                 of the shipment happened within the mode's allowance for a step. In full: the quantity the
//                 site counted in was at least the quantity ordered, of the lines with a receipt recorded.
//                 Both are shares with a 95% Wilson range. Measured
import type { KernelEvent, ShipmentState } from './types';
import type { OrderState } from './orders';
import { wilson } from './stats';
import { legSla } from './sla';
import { lineKey, linesOf, receivedOf } from './stock';
import type { FamilyId } from './eventfamily';

const D = 864e5;
const H = 36e5;
export const WARN_D = 30;
export const MAX_LIFT_D = 30;

export type DocKind = 'insurance' | 'licence' | 'certificate';
export const DOC_KIND_LABEL: Record<DocKind, string> = { insurance: 'Insurance', licence: 'Licence', certificate: 'Certificate' };
export interface PartnerDoc {
  id: string;
  kind: DocKind;
  name: string; // "Carrier liability insurance", "National permit"…
  expiresAt: number;
}
/** `subject` is `carrier:<party id>` or `supplier:<client>|<origin>`. */
export type OnboardingEvent =
  | { type: 'PARTNER_DOC_SET'; subject: string; doc: PartnerDoc; sample?: boolean }
  | { type: 'PARTNER_DOC_REMOVED'; subject: string; docId: string }
  | { type: 'PARTNER_STEP_SET'; subject: string; step: string; done: boolean }
  | { type: 'SUPPLIER_NAMED'; key: string; name: string }
  | { type: 'CARRIER_BLOCK_LIFTED'; partyId: string; reason: string; until: number };

/** Security-pack family of each OnboardingEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ONBOARDING_EVENT_FAMILY: Record<OnboardingEvent['type'], FamilyId> = {
  PARTNER_DOC_SET: 'reference',
  PARTNER_DOC_REMOVED: 'reference',
  PARTNER_STEP_SET: 'reference',
  SUPPLIER_NAMED: 'reference',
  CARRIER_BLOCK_LIFTED: 'reference',
};

export type DocState = 'valid' | 'expiring' | 'expired';
export interface DocView extends PartnerDoc {
  state: DocState;
  days: number; // to expiry; negative once expired
}
export interface Lift {
  reason: string;
  until: number;
  by: string;
  at: number;
}
export interface Partner {
  subject: string;
  docs: DocView[];
  steps: Record<string, boolean>;
  lift?: Lift;
}
export interface Onboarding {
  partners: Map<string, Partner>;
  names: Map<string, string>; // supplier key -> name
  hasSample: boolean;
}
export const carrierSubject = (partyId: string) => `carrier:${partyId}`;
export const supplierSubject = (key: string) => `supplier:${key}`;
export const supplierKey = (clientId: string, origin: string) => `${clientId}|${origin}`;

type Ev<T extends OnboardingEvent['type']> = Extract<KernelEvent, { type: T }>;
const okDoc = (d: PartnerDoc) => !!d?.id && ['insurance', 'licence', 'certificate'].includes(d.kind) && typeof d.name === 'string' && !!d.name.trim() && Number.isFinite(d.expiresAt) && d.expiresAt > 0;
export function projectOnboarding(events: KernelEvent[], now: number): Onboarding {
  const o: Onboarding = { partners: new Map(), names: new Map(), hasSample: false };
  const raw = new Map<string, Map<string, PartnerDoc>>();
  const get = (subject: string) => {
    let p = o.partners.get(subject);
    if (!p) o.partners.set(subject, (p = { subject, docs: [], steps: {} }));
    return p;
  };
  for (const e of events) {
    if (e.type === 'PARTNER_DOC_SET') {
      const x = e as Ev<'PARTNER_DOC_SET'>;
      if (!x.subject || !okDoc(x.doc)) continue;
      if (x.sample) o.hasSample = true;
      get(x.subject);
      const m = raw.get(x.subject) ?? new Map<string, PartnerDoc>();
      m.set(x.doc.id, { id: x.doc.id, kind: x.doc.kind, name: x.doc.name.trim().slice(0, 80), expiresAt: x.doc.expiresAt });
      raw.set(x.subject, m);
    } else if (e.type === 'PARTNER_DOC_REMOVED') raw.get((e as Ev<'PARTNER_DOC_REMOVED'>).subject)?.delete((e as Ev<'PARTNER_DOC_REMOVED'>).docId);
    else if (e.type === 'PARTNER_STEP_SET') {
      const x = e as Ev<'PARTNER_STEP_SET'>;
      if (x.subject && x.step) get(x.subject).steps[x.step] = !!x.done;
    } else if (e.type === 'SUPPLIER_NAMED') {
      const x = e as Ev<'SUPPLIER_NAMED'>;
      if (x.key && x.name?.trim()) o.names.set(x.key, x.name.trim().slice(0, 80));
    } else if (e.type === 'CARRIER_BLOCK_LIFTED') {
      const x = e as Ev<'CARRIER_BLOCK_LIFTED'>;
      // at most 30 days from when it was given, and never without a reason
      if (x.partyId && x.reason?.trim() && Number.isFinite(x.until)) get(carrierSubject(x.partyId)).lift = { reason: x.reason.trim().slice(0, 200), until: Math.min(x.until, e.recordedAt + MAX_LIFT_D * D), by: e.actor, at: e.recordedAt };
    }
  }
  for (const [subject, m] of raw) {
    get(subject).docs = [...m.values()]
      .map((d) => {
        const days = Math.ceil((d.expiresAt - now) / D);
        return { ...d, days, state: (d.expiresAt <= now ? 'expired' : days <= WARN_D ? 'expiring' : 'valid') as DocState };
      })
      .sort((a, b) => a.expiresAt - b.expiresAt);
  }
  return o;
}

export interface Block {
  partyId: string;
  expired: DocView[];
  why: string;
  /** an admin lifted it and the lift still holds */
  lifted?: Lift;
}
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Whether a carrier is blocked from new bookings now, and why. Null when nothing has lapsed. */
export function carrierBlock(o: Onboarding, partyId: string, now: number): Block | null {
  const p = o.partners.get(carrierSubject(partyId));
  const expired = p?.docs.filter((d) => d.state === 'expired') ?? [];
  if (!p || !expired.length) return null;
  const why = expired.map((d) => `${d.name} expired on ${ymd(d.expiresAt)}`).join('; ');
  // a lift covers what had lapsed when it was given; a document expiring after that ends it
  const holds = p.lift && p.lift.until > now && expired.every((d) => d.expiresAt <= p.lift!.at);
  return { partyId, expired, why, lifted: holds ? p.lift : undefined };
}
/** The carriers that may not be sent a tender or awarded a lane right now. */
export function blockedCarriers(o: Onboarding, now: number): Map<string, Block> {
  const out = new Map<string, Block>();
  for (const subject of o.partners.keys()) {
    if (!subject.startsWith('carrier:')) continue;
    const b = carrierBlock(o, subject.slice(8), now);
    if (b && !b.lifted) out.set(b.partyId, b);
  }
  return out;
}
export const blockText = (name: string, b: Block) => `${name} cannot be booked: ${b.why}. An admin can lift the block with a reason, or the document can be renewed.`;

export interface CheckItem {
  id: string;
  label: string;
  done: boolean;
  /** read from the records, not ticked by hand */
  auto: boolean;
  note?: string;
}
export const CARRIER_STEPS: [string, string][] = [
  ['bank', 'Bank details verified'],
  ['contacts', 'Contacts for operations and escalation'],
  ['feed', 'Status feed agreed'],
];
export const SUPPLIER_STEPS: [string, string][] = [
  ['contacts', 'Contacts for orders and escalation'],
  ['packing', 'Packing and labelling standard agreed'],
  ['booking', 'Booking window agreed'],
];
const docItem = (p: Partner | undefined, kind: DocKind, label: string): CheckItem => {
  const docs = p?.docs.filter((d) => d.kind === kind) ?? [];
  const ok = docs.some((d) => d.state !== 'expired');
  return { id: `doc:${kind}`, label, done: ok, auto: true, note: !docs.length ? 'not on file' : ok ? undefined : 'expired' };
};
export function checklist(o: Onboarding, subject: string, hasRateCard = false): CheckItem[] {
  const p = o.partners.get(subject);
  const steps = (list: [string, string][]) => list.map(([id, label]) => ({ id, label, done: !!p?.steps[id], auto: false }));
  if (subject.startsWith('carrier:')) return [docItem(p, 'insurance', 'Insurance in date'), docItem(p, 'licence', 'Operating licence in date'), { id: 'card', label: 'Contract or rate card on file', done: hasRateCard, auto: true, note: hasRateCard ? undefined : 'none published' }, ...steps(CARRIER_STEPS)];
  return [docItem(p, 'certificate', 'Quality or export certificate in date'), ...steps(SUPPLIER_STEPS)];
}
export const progress = (items: CheckItem[]) => ({ done: items.filter((i) => i.done).length, of: items.length, complete: items.every((i) => i.done) });

export type PartnerQueue = 'all' | 'blocked' | 'expiring' | 'incomplete';
/** The Partners carrier list by queue (#1902): blocked from new bookings (a lift that still holds
 *  is not blocked), a document expiring within the warning window, or an incomplete checklist.
 *  The same blocked and expiring meanings the Partners summary counts, so they never disagree. */
export function filterPartners<T extends { block: Block | null; partner?: Partner; prog: { complete: boolean } }>(list: readonly T[], queue: PartnerQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'blocked') return list.filter((r) => r.block && !r.block.lifted);
  if (queue === 'expiring') return list.filter((r) => r.partner?.docs.some((d) => d.state === 'expiring'));
  return list.filter((r) => !r.prog.complete);
}

// ---------- supplier performance ----------
export interface Share {
  k: number;
  n: number;
  value: number | null;
  lo: number;
  hi: number;
}
const share = (k: number, n: number): Share => {
  const [lo, hi] = wilson(k, n);
  return { k, n, value: n ? k / n : null, lo, hi };
};
export interface SupplierPerf {
  key: string;
  clientId: string;
  origin: string;
  shipments: number;
  handedOver: Share; // of shipments whose first step has a recorded time
  lines: number;
  inFull: Share; // of lines with a receipt recorded
  shortUnits: number;
}
/** Suppliers by client and origin, over shipments delivered in the period that carry order lines. */
export function supplierPerf(ships: Iterable<ShipmentState>, from: number, to: number, ordersByShip?: Map<string, OrderState[]>): SupplierPerf[] {
  const acc = new Map<string, { clientId: string; origin: string; shipments: number; ok: number; timed: number; lines: number; rec: number; full: number; short: number }>();
  for (const s of ships) {
    if (!s.actualDelivery || s.actualDelivery < from || s.actualDelivery >= to) continue;
    const lines = linesOf(s, ordersByShip);
    if (!lines.length) continue;
    const key = supplierKey(s.plan.clientId, s.plan.origin);
    const a = acc.get(key) ?? { clientId: s.plan.clientId, origin: s.plan.origin, shipments: 0, ok: 0, timed: 0, lines: 0, rec: 0, full: 0, short: 0 };
    a.shipments++;
    const leg = s.legs[0];
    const first = leg?.milestones[0];
    if (first?.act != null) {
      a.timed++;
      if ((first.act - first.plannedAt) / H <= legSla(leg).milestoneGraceH) a.ok++;
    }
    const got = receivedOf(s);
    for (const l of lines) {
      a.lines++;
      const r = got?.get(lineKey(l));
      if (!r) continue;
      a.rec++;
      if (r.qty >= l.qty) a.full++;
      else a.short += l.qty - r.qty;
    }
    acc.set(key, a);
  }
  return [...acc.entries()]
    .map(([key, a]) => ({ key, clientId: a.clientId, origin: a.origin, shipments: a.shipments, handedOver: share(a.ok, a.timed), lines: a.lines, inFull: share(a.full, a.rec), shortUnits: a.short }))
    .sort((x, y) => y.shipments - x.shipments || x.key.localeCompare(y.key));
}

/**
 * Made-up documents for practice: every carrier in date, except that the carriers named in `lapsed` have an
 * expired insurance and those in `expiring` one about to expire. The caller passes made-up carriers there, so
 * no real company is shown with a lapsed document. Sandbox only; the caller gates it.
 */
export function sampleDocs(partyIds: string[], now: number, lapsed: string[] = [], expiring: string[] = []): OnboardingEvent[] {
  const out: OnboardingEvent[] = [];
  [...partyIds].sort().forEach((id, i) => {
    const ins = lapsed.includes(id) ? now - 6 * D : expiring.includes(id) ? now + 12 * D : now + (120 + ((i * 37) % 200)) * D;
    out.push({ type: 'PARTNER_DOC_SET', subject: carrierSubject(id), doc: { id: 'ins', kind: 'insurance', name: 'Carrier liability insurance', expiresAt: ins }, sample: true });
    if (i % 4 !== 2) out.push({ type: 'PARTNER_DOC_SET', subject: carrierSubject(id), doc: { id: 'lic', kind: 'licence', name: 'Operating licence', expiresAt: now + (200 + ((i * 53) % 300)) * D }, sample: true });
  });
  return out;
}
