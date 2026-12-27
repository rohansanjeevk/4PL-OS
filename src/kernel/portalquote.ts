// Self-service quotes in the client portal (#188). A client user asks for a price for one shipment; it lands in
// Quotes (#121), where a person prices it and approves the price; only then does the client see it, in the
// portal, with prices only (rule 4, rule 11). The client accepts or declines; an accepted quote becomes an order.
//
// Everything is events. The portal user cannot write to the team's log directly: two database functions do it
// for them (supabase/migrations/…_portal_quotes.sql), with the client forced to their own:
//   request_portal_quote  writes QUOTE_REQUESTED, after the same checks as `requestErrors` below
//   answer_portal_quote   writes QUOTE_ANSWERED, and for an acceptance ORDER_CREATED from `orderFromRequest`,
//                         in one batch, only for the latest approved version and before it expires
// A team member can record either on the client's behalf (a request or an answer that came by email or phone).
//
// The client reads them back from the client-safe copy (`client_events`), which keeps only the fields named in
// `clientSafeQuote` below, the same allowlist as `client_safe()` in that migration: a sent quote reaches the
// client only when it carries an `offer` (a quote priced from a client's request), and then with its prices and
// surcharges alone, never cost, carrier, margin or the lateness estimate.
import * as clock from './clock';
import type { KernelEvent, Mode } from './types';
import type { Order } from './orders';
import type { QuoteState, Quote } from './quote';
import { newLane, laneName } from './quote';
import { LOC, applyReference, type Location } from './ref';
import { inWorkspace } from './work';
import { allLanes, applyLanes, laneFrom, laneServes, laneTo, LANE_MODES, type Lane } from './lanes';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const REQUEST_MODES: Mode[] = ['ocean', 'air', 'road'];
export const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP'] as const;
/** At most this many requests a day per client (the database function refuses more). */
export const REQUESTS_A_DAY = 20;
export const REQUEST_ID = /^qr_[a-z0-9]{6,40}$/;

/** One shipment a client wants priced; on acceptance it becomes one order. */
export interface QuoteRequest {
  id: string; // made in the browser, qr_…
  clientId: string;
  mode: Mode;
  from: string;
  to: string;
  readyAt: number;
  requiredAt: number;
  description: string;
  pieces: number;
  weightKg: number;
  volumeCbm: number;
  incoterm: string;
  po?: string;
  note?: string;
}
export type Via = 'portal' | 'email' | 'phone';
/** What the client sees of a priced quote: carried on QUOTE_SENT when the quote prices a client's request. */
export interface QuoteOffer {
  clientId: string;
  requestId: string;
  number: string;
  title: string;
  lanes: { key: string; mode: Mode; from: string; to: string; volume: number }[];
}
export type PortalQuoteEvent =
  | { type: 'QUOTE_REQUESTED'; request: QuoteRequest; via: Via }
  | { type: 'QUOTE_ANSWERED'; quoteId: string; requestId: string; clientId: string; version: number; answer: 'accepted' | 'declined'; via: Via; reason?: string };

/** Security-pack family of each PortalQuoteEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PORTAL_QUOTE_EVENT_FAMILY: Record<PortalQuoteEvent['type'], FamilyId> = {
  QUOTE_REQUESTED: 'quotes',
  QUOTE_ANSWERED: 'quotes',
};

/** The routes a client can ask for: the lanes in the lane book (the same list Orders plans on), each with its main
 *  mode, so an accepted quote gives an order that can be planned. Only lanes open to the client when one is given.
 *  In the artifact and the app this is the workspace's book: the sample lanes in the sandbox, the team's own in live.
 *  The client portal page (ClientPortal, Supabase) runs without the kernel: it loads the lanes open to its client
 *  from `portal_reference` and folds them in with `applyPortalReference` (#380), and `request_portal_quote` refuses a
 *  route that is not one of them (supabase/migrations/…_portal_lanes.sql). */
export interface Route {
  from: string;
  to: string;
  mode: Mode;
}
export function requestRoutes(clientId?: string, lanes: Lane[] = allLanes()): Route[] {
  const seen = new Map<string, Route>();
  for (const p of lanes) {
    if (!laneServes(p, clientId)) continue;
    const modes = p.legs.map((l) => l.mode);
    const mode: Mode = modes.includes('ocean') ? 'ocean' : modes.includes('air') ? 'air' : 'road';
    const from = laneFrom(p);
    const to = laneTo(p);
    if (from === to) continue;
    seen.set(`${mode}|${from}|${to}`, { from, to, mode });
  }
  return [...seen.values()];
}

/** What `portal_reference(team)` gives a client user (#380): the team's live lanes open to their client (legs with
 *  mode, from and to only: no label, transit times or list of clients), the team's own places on them, and their
 *  client's name. */
export interface PortalReference {
  lanes: { id: string; legs: { mode: Mode; from: string; to: string }[] }[];
  places: Location[];
  client?: { id: string; name: string };
}
/** Read a `portal_reference` reply, keeping only well-formed lanes and places. */
export function readPortalReference(x: unknown): PortalReference {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
  const lanes: PortalReference['lanes'] = [];
  for (const l of Array.isArray(o.lanes) ? o.lanes : []) {
    const legs = Array.isArray(l?.legs) ? l.legs : [];
    if (!str(l?.id) || !legs.length || !legs.every((g: { mode?: unknown; from?: unknown; to?: unknown }) => LANE_MODES.includes(g?.mode as Mode) && str(g?.from) && str(g?.to))) continue;
    lanes.push({ id: l.id, legs: legs.map((g: { mode: Mode; from: string; to: string }) => ({ mode: g.mode, from: g.from, to: g.to })) });
  }
  const places = (Array.isArray(o.places) ? o.places : []).filter((p): p is Location => str(p?.id) && str(p?.name));
  const c = o.client as { id?: unknown; name?: unknown } | undefined;
  return { lanes, places, ...(c && str(c.id) && str(c.name) ? { client: { id: c.id, name: c.name } } : {}) };
}
/** Fold a client's reference into the page's lane book and place list: the portal is a live view, so it offers only
 *  these lanes (none when the team has opened none to the client). The sample places and clients stay as names. */
export function applyPortalReference(ref: PortalReference) {
  const placeOf = (p: Partial<Location> & { id: string; name: string }): Location => ({ code: p.id, kind: 'dc', country: '', lat: 0, lon: 0, tz: 'UTC', ...p });
  applyReference({ clients: ref.client ? [{ id: ref.client.id, name: ref.client.name, short: ref.client.name, sla: 'standard' }] : [], parties: [], locations: ref.places.map(placeOf), lanes: [] }, true);
  applyLanes(
    ref.lanes.map((l) => ({ id: l.id, label: `${LOC[laneFrom(l as Lane)]?.name ?? laneFrom(l as Lane)} to ${LOC[laneTo(l as Lane)]?.name ?? laneTo(l as Lane)}`, legs: l.legs.map((g) => ({ ...g, transitH: 0 })) })),
    false,
  );
}

export const newRequestId = (t = clock.now(), r = Math.random) => `qr_${t.toString(36)}${Math.floor(r() * 36 ** 6).toString(36).padStart(6, '0')}`;

/** What is wrong with a request, in plain words; empty when it can be sent. The database function checks the same bounds. */
export function requestErrors(r: Partial<QuoteRequest>, now: number): string[] {
  const out: string[] = [];
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  if (!r.id || !REQUEST_ID.test(r.id)) out.push('The request has no valid id.');
  if (!r.mode || !REQUEST_MODES.includes(r.mode)) out.push('Choose sea, air or road.');
  if (!r.from || !LOC[r.from]) out.push('Choose where it starts.');
  if (!r.to || !LOC[r.to]) out.push('Choose where it goes.');
  if (r.from && r.from === r.to) out.push('Start and end must be different places.');
  else if (r.from && r.to && LOC[r.from] && LOC[r.to] && r.mode && !requestRoutes(r.clientId).some((x) => x.from === r.from && x.to === r.to && x.mode === r.mode)) out.push('There is no lane for that route and mode yet. Choose another, or ask your logistics team.');
  if (!num(r.readyAt, now - 2 * D, now + 365 * D)) out.push('The ready date must be from today to a year ahead.');
  if (!num(r.requiredAt, now - 2 * D, now + 400 * D) || (typeof r.readyAt === 'number' && (r.requiredAt ?? 0) <= r.readyAt)) out.push('The delivery date must be after the ready date.');
  const desc = (r.description ?? '').trim();
  if (desc.length < 1 || desc.length > 200) out.push('Say what the goods are, in up to 200 characters.');
  if (!num(r.pieces, 1, 100000) || !Number.isInteger(r.pieces)) out.push('Pieces must be a whole number from 1 to 100,000.');
  if (!num(r.weightKg, 0.1, 1_000_000)) out.push('Weight must be from 0.1 kg to 1,000,000 kg.');
  if (!num(r.volumeCbm, 0.001, 10000)) out.push('Volume must be from 0.001 to 10,000 cubic metres.');
  if (!r.incoterm || !(INCOTERMS as readonly string[]).includes(r.incoterm)) out.push('Choose the delivery terms.');
  if ((r.po ?? '').length > 40) out.push('The order reference can be up to 40 characters.');
  if ((r.note ?? '').length > 1000) out.push('The note can be up to 1,000 characters.');
  return out;
}

/** The order an accepted quote creates. The database function builds the same object (keep the two in step). */
export const orderIdFor = (requestId: string) => `ORD-${requestId}`;
export function orderFromRequest(r: QuoteRequest): Order {
  return {
    id: orderIdFor(r.id),
    ref: r.po?.trim() || `QR-${r.id.slice(3).toUpperCase()}`,
    clientId: r.clientId,
    origin: r.from,
    destination: r.to,
    readyAt: r.readyAt,
    requiredAt: r.requiredAt,
    incoterm: r.incoterm,
    lines: [{ sku: 'QUOTED', description: r.description, qty: r.pieces, weightKg: r.weightKg, volumeCbm: r.volumeCbm }],
    weightKg: r.weightKg,
    volumeCbm: r.volumeCbm,
  };
}

/** A draft quote for a request: one lane, one shipment. Air is priced on the chargeable weight (1 cbm = 167 kg). */
export function quoteFromRequest(r: QuoteRequest, number: string, opts: { id: string; margin: number; lateCostPerDayInr: number }): Quote {
  const lane = newLane(r.mode, r.from, r.to, 1);
  const units = r.mode === 'air' ? Math.max(1, Math.ceil(Math.max(r.weightKg, r.volumeCbm * 167))) : lane.units;
  return {
    id: opts.id,
    number,
    clientId: r.clientId,
    requestId: r.id,
    title: `${r.description.slice(0, 60)}, ${laneName(r)}`,
    lanes: [{ ...lane, units }],
    margin: opts.margin,
    lateCostPerDayInr: opts.lateCostPerDayInr,
    surcharge: false,
    validDays: 14,
  };
}

/** The client's view of a sent quote, for QUOTE_SENT: only quotes priced from a client's request, only prices. */
export function offerFor(q: Quote): QuoteOffer | undefined {
  if (!q.requestId || !q.clientId) return undefined;
  return { clientId: q.clientId, requestId: q.requestId, number: q.number, title: q.title, lanes: q.lanes.map((l) => ({ key: l.key, mode: l.mode, from: l.from, to: l.to, volume: l.volume })) };
}

// ---------- the allowlist (the same as client_safe() in the migration) ----------
type Obj = Record<string, unknown>;
const pick = (o: unknown, keys: string[]): Obj => {
  const out: Obj = {};
  if (o && typeof o === 'object') for (const k of keys) if ((o as Obj)[k] != null) out[k] = (o as Obj)[k];
  return out;
};
const BASE = ['id', 'aggregateId', 'shipmentId', 'type', 'occurredAt', 'recordedAt', 'source', 'ws'];
export const REQUEST_KEYS = ['id', 'clientId', 'mode', 'from', 'to', 'readyAt', 'requiredAt', 'description', 'pieces', 'weightKg', 'volumeCbm', 'incoterm', 'po', 'note'];
/** The client-safe form of a quote event, or null when it is not for clients. */
export function clientSafeQuote(e: KernelEvent): KernelEvent | null {
  if (e.ws !== 'live') return null;
  const x = e as unknown as Obj;
  const base = pick(x, BASE);
  if (e.type === 'QUOTE_REQUESTED') return { ...base, ...pick(x, ['via']), request: pick(x.request, REQUEST_KEYS) } as unknown as KernelEvent;
  if (e.type === 'QUOTE_SENT') {
    if (!x.offer || typeof x.offer !== 'object') return null;
    const o = x.offer as Obj;
    return {
      ...base,
      ...pick(x, ['quoteId', 'version', 'validTo']),
      offer: { ...pick(o, ['clientId', 'requestId', 'number', 'title']), lanes: (Array.isArray(o.lanes) ? o.lanes : []).map((l) => pick(l, ['key', 'mode', 'from', 'to', 'volume'])) },
      lines: (Array.isArray(x.lines) ? x.lines : []).map((l) => pick(l, ['laneKey', 'priceInr', 'surchargeInr'])),
    } as unknown as KernelEvent;
  }
  if (e.type === 'QUOTE_OUTCOME') return x.clientId ? ({ ...base, ...pick(x, ['quoteId', 'outcome', 'clientId']) } as unknown as KernelEvent) : null;
  if (e.type === 'QUOTE_ANSWERED') return { ...base, ...pick(x, ['quoteId', 'requestId', 'clientId', 'version', 'answer', 'via', 'reason']) } as unknown as KernelEvent;
  return null;
}
/** The client a client-safe quote event belongs to ('' for none), as copy_client_events routes it. */
export function quoteClientOf(e: KernelEvent): string {
  const x = e as unknown as Obj;
  if (e.type === 'QUOTE_REQUESTED') return String((x.request as Obj | undefined)?.clientId ?? '');
  if (e.type === 'QUOTE_SENT') return String((x.offer as Obj | undefined)?.clientId ?? '');
  if (e.type === 'QUOTE_OUTCOME' || e.type === 'QUOTE_ANSWERED') return String(x.clientId ?? '');
  return '';
}

// ---------- the client's quotes ----------
export type PortalQuoteStatus = 'waiting' | 'offered' | 'accepted' | 'declined' | 'expired' | 'withdrawn' | 'closed';
export interface PortalQuote {
  request: QuoteRequest;
  askedAt: number;
  via: Via;
  status: PortalQuoteStatus;
  /** the latest approved version, prices only */
  offer?: { quoteId: string; number: string; version: number; validTo: number; lanes: QuoteOffer['lanes']; lines: { laneKey: string; priceInr: number | null; surchargeInr: number | null }[] };
  answer?: { answer: 'accepted' | 'declined'; at: number; via: Via; version: number };
  orderRef?: string;
}
/** This client's quote requests and what came of them, newest first, from the client-safe copy (anything else is dropped). */
export function portalQuotes(events: KernelEvent[], clientId: string, now: number): PortalQuote[] {
  const byReq = new Map<string, PortalQuote>();
  const reqOfQuote = new Map<string, string>();
  for (const raw of events) {
    if (!inWorkspace(raw, 'live')) continue;
    const e = clientSafeQuote(raw);
    if (!e || quoteClientOf(e) !== clientId) continue;
    const x = e as unknown as Obj;
    if (e.type === 'QUOTE_REQUESTED') {
      const r = x.request as QuoteRequest;
      if (!r?.id || byReq.has(r.id)) continue;
      byReq.set(r.id, { request: r, askedAt: e.recordedAt, via: (x.via as Via) ?? 'portal', status: 'waiting' });
    } else if (e.type === 'QUOTE_SENT') {
      const o = x.offer as QuoteOffer;
      const p = byReq.get(o.requestId);
      if (!p || p.answer || p.status === 'withdrawn' || p.status === 'closed') continue;
      const v = Number(x.version);
      if (p.offer && p.offer.quoteId === x.quoteId && p.offer.version >= v) continue;
      const lines = (x.lines as { laneKey: string; priceInr?: number; surchargeInr?: number }[]).map((l) => ({ laneKey: l.laneKey, priceInr: l.priceInr ?? null, surchargeInr: l.surchargeInr ?? null }));
      if (lines.every((l) => l.priceInr == null)) continue;
      p.offer = { quoteId: String(x.quoteId), number: o.number, version: v, validTo: Number(x.validTo), lanes: o.lanes, lines };
      p.status = 'offered';
      reqOfQuote.set(String(x.quoteId), o.requestId);
    } else if (e.type === 'QUOTE_OUTCOME') {
      const p = byReq.get(reqOfQuote.get(String(x.quoteId)) ?? '');
      if (!p || p.answer || p.offer?.quoteId !== x.quoteId) continue;
      if (x.outcome === 'withdrawn') p.status = 'withdrawn';
      else if (p.status === 'offered') p.status = 'closed';
    } else if (e.type === 'QUOTE_ANSWERED') {
      const p = byReq.get(String(x.requestId));
      // the same rule as the database function and projectQuotes: the latest version, before it expires, once
      if (!p?.offer || p.answer || p.status !== 'offered' || p.offer.quoteId !== x.quoteId || p.offer.version !== Number(x.version) || e.recordedAt > p.offer.validTo) continue;
      const answer = x.answer === 'accepted' ? 'accepted' : 'declined';
      p.answer = { answer, at: e.recordedAt, via: (x.via as Via) ?? 'portal', version: Number(x.version) };
      p.status = answer;
      if (answer === 'accepted') p.orderRef = orderFromRequest(p.request).ref;
    }
  }
  for (const p of byReq.values()) if (p.status === 'offered' && p.offer && now > p.offer.validTo) p.status = 'expired';
  return [...byReq.values()].sort((a, b) => b.askedAt - a.askedAt);
}

// ---------- the team's side ----------
export interface RequestState {
  request: QuoteRequest;
  askedAt: number;
  askedBy: string;
  via: Via;
  /** the newest quote drafted for it */
  quote?: QuoteState;
  status: 'new' | 'pricing' | 'offered' | 'accepted' | 'declined' | 'expired' | 'closed';
}
/** Requests from clients, newest first, with the quote that prices each. */
export function projectRequests(events: KernelEvent[], quotes: Map<string, QuoteState>, now: number): RequestState[] {
  const out = new Map<string, RequestState>();
  for (const e of events) {
    if (e.type !== 'QUOTE_REQUESTED' || !e.request?.id || out.has(e.request.id)) continue;
    out.set(e.request.id, { request: e.request, askedAt: e.recordedAt, askedBy: e.actor, via: e.via ?? 'portal', status: 'new' });
  }
  for (const q of quotes.values()) {
    const r = q.requestId ? out.get(q.requestId) : undefined;
    if (r && (!r.quote || q.draftedAt >= r.quote.draftedAt)) r.quote = q;
  }
  for (const r of out.values()) {
    const q = r.quote;
    if (!q) continue;
    const v = q.versions[q.versions.length - 1];
    r.status =
      q.answer?.answer === 'accepted' ? 'accepted'
      : q.answer?.answer === 'declined' ? 'declined'
      : q.status === 'draft' ? 'pricing'
      : q.status === 'sent' ? (v && now > v.validTo ? 'expired' : 'offered')
      : 'closed';
  }
  return [...out.values()].sort((a, b) => b.askedAt - a.askedAt);
}

export const REQUEST_STATUS: Record<RequestState['status'], string> = { new: 'New', pricing: 'Being priced', offered: 'Price with the client', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', closed: 'Closed' };
/** Who asked, in plain words: a client user's actor id is `client:<user>`. */
export const askedByLabel = (r: Pick<RequestState, 'via' | 'askedBy'>, nameOf: (id: string) => string) => (r.via === 'portal' ? 'the client, in the portal' : `${nameOf(r.askedBy)}, from ${r.via === 'email' ? 'an email' : 'a call'}`);
