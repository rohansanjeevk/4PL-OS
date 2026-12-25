// The warehouse's handheld scanner (#516, slice 6): what a scan means at each job, kept apart from the screen so the
// rules can be tested. A scan is a printed location label, a location typed as it reads (A01-03-2), a notice's reference
// or an item code. Every job ends in the same events the warehouse screen writes (wms.ts), so the rules there still
// decide; a scan that does not fit is answered with what to scan instead and changes nothing.
//
//   receive   scan the notice, then one scan per pallet counted in. What was not scanned is short, what was not on the
//             notice is extra, and both are kept as counted, never evened out
//   put away  scan the pallet's item, then the empty location it went into
//   pick      the screen names the oldest pallet to take; the scan of its location confirms it. Another location is
//             refused, so first in, first out holds on the floor too
import { hash } from './ids';
import { atDock, nextPick, palletAt, type WmsAsn, type WmsEvent, type WmsLine, type WmsPallet, type WmsState } from './wms';

const LABEL = '4PL-LOC';
const LOCATION = /^A\d{2}-\d{2}-\d$/;
/** What a printed location label holds: the site too, since locations are named alike at every site. */
export const locationLabel = (site: string, location: string) => `${LABEL}|${site}|${location}`;
export type Scanned = { kind: 'location'; site?: string; location: string } | { kind: 'code'; code: string } | { kind: 'nothing' };
export function readScan(text: string): Scanned {
  const t = text.trim();
  if (!t) return { kind: 'nothing' };
  const p = t.split('|');
  if (p.length === 3 && p[0] === LABEL && LOCATION.test(p[2])) return { kind: 'location', site: p[1], location: p[2] };
  if (LOCATION.test(t.toUpperCase())) return { kind: 'location', location: t.toUpperCase() };
  return { kind: 'code', code: t };
}
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A notice's id: a customer's reference is one notice, so sending it again corrects it until it is received (rule 1). */
export const noticeId = (customerId: string, ref: string) => `asn-${customerId}-${hash(ref.trim().toLowerCase())}`;
/** The notice a customer's reference already has, whoever sent it (one from the portal has the database's own id), or
 *  its new id. */
export const noticeFor = (st: WmsState, customerId: string, ref: string) => [...st.asns.values()].find((a) => a.customerId === customerId && same(a.ref, ref))?.asnId ?? noticeId(customerId, ref);
/** The id of a pick list typed in rather than made from an order in the OS. */
export const typedPickId = (customerId: string, ref: string) => `pick-${customerId}-${hash(ref.trim().toLowerCase())}`;

/** Notices still expected at a site, the soonest first. */
export const expectedAt = (st: WmsState, site: string): WmsAsn[] =>
  [...st.asns.values()].filter((a) => a.status === 'expected' && st.customers.get(a.customerId)?.site === site).sort((a, b) => a.expectedAt - b.expectedAt || a.ref.localeCompare(b.ref));
/** Pick lists at a site with a pallet left to take. */
export const toPickAt = (st: WmsState, site: string) => [...st.picks.values()].filter((p) => (p.status === 'open' || p.status === 'picking') && st.customers.get(p.customerId)?.site === site);
/** Pallets at a site's dock waiting for a location, the notice received first at the top. */
export const dockAt = (st: WmsState, site: string) =>
  atDock(st)
    .filter((d) => st.customers.get(d.customerId)?.site === site)
    .sort((a, b) => st.asns.get(a.asnId)!.received!.at - st.asns.get(b.asnId)!.received!.at || a.sku.localeCompare(b.sku));

export interface Answer<S> {
  state: S;
  ok: boolean;
  say: string;
  event?: WmsEvent;
}

// ---------- receive ----------
export interface ReceiveJob {
  asnId?: string;
  /** pallets scanned, by item as the notice spells it */
  counted: Record<string, number>;
}
export const newReceive = (): ReceiveJob => ({ counted: {} });
export function scanReceive(st: WmsState, site: string, job: ReceiveJob, text: string): Answer<ReceiveJob> {
  const s = readScan(text);
  const keep = (say: string): Answer<ReceiveJob> => ({ state: job, ok: false, say });
  if (s.kind === 'nothing') return keep('Nothing was read. Scan again.');
  if (s.kind === 'location') return keep('That is a location. Pallets are counted in first, then put away.');
  const asn = job.asnId ? st.asns.get(job.asnId) : undefined;
  if (!asn) {
    const hits = expectedAt(st, site).filter((a) => same(a.ref, s.code));
    if (hits.length === 1) return { state: { asnId: hits[0].asnId, counted: {} }, ok: true, say: `${hits[0].ref} for ${st.customers.get(hits[0].customerId)?.name}. Scan each pallet's item once.` };
    if (hits.length > 1) return keep(`${hits.length} customers have a notice ${s.code}. Choose one from the list.`);
    const alike = [...st.asns.values()].filter((a) => same(a.ref, s.code));
    const other = alike.find((a) => st.customers.get(a.customerId)?.site === site) ?? alike[0];
    return keep(other ? (other.received ? `${other.ref} was already received.` : `${other.ref} is expected at another site.`) : `No notice ${s.code} is expected here.`);
  }
  if (same(asn.ref, s.code)) return keep(`${asn.ref} is open. Scan the pallets' items.`);
  const sku = asn.lines.find((l) => same(l.sku, s.code))?.sku ?? Object.keys(job.counted).find((x) => same(x, s.code)) ?? s.code;
  if (sku.length > 60) return keep('That code is too long to be an item.');
  const n = (job.counted[sku] ?? 0) + 1;
  const asked = asn.lines.filter((l) => l.sku === sku).reduce((a, l) => a + l.pallets, 0);
  const state = { ...job, counted: { ...job.counted, [sku]: n } };
  return { state, ok: true, say: !asked ? `${sku} is not on the notice. Counted as extra: ${n}.` : n > asked ? `${sku}: ${n}, more than the ${asked} on the notice.` : `${sku}: ${n} of ${asked}.` };
}
/** Take the last scan of an item back. */
export function uncount(job: ReceiveJob, sku: string): ReceiveJob {
  const n = (job.counted[sku] ?? 0) - 1;
  const counted = { ...job.counted, [sku]: n };
  if (n <= 0) delete counted[sku];
  return { ...job, counted };
}
/** Units on one pallet of an item by the notice, or null where the notice cannot say: a person counts them then. */
export function unitsPerPallet(asn: WmsAsn, sku: string): number | null {
  const ls = asn.lines.filter((l) => l.sku === sku && l.pallets > 0);
  const pallets = ls.reduce((a, l) => a + l.pallets, 0);
  return pallets ? ls.reduce((a, l) => a + l.units, 0) / pallets : null;
}
/** The counted lines of a receipt. `units` holds what a person typed for an item; the rest follow the notice's pallets. */
export function receiptLines(asn: WmsAsn, job: ReceiveJob, units: Record<string, number> = {}): { lines: WmsLine[]; missing: string[] } {
  const lines: WmsLine[] = [];
  const missing: string[] = [];
  for (const [sku, pallets] of Object.entries(job.counted).sort(([a], [b]) => a.localeCompare(b))) {
    const per = unitsPerPallet(asn, sku);
    const u = units[sku] ?? (per == null ? undefined : Math.round(per * pallets));
    if (u == null || !Number.isFinite(u) || u < 0) missing.push(sku);
    else lines.push({ sku, pallets, units: u });
  }
  return { lines, missing };
}

// ---------- put away ----------
export interface PutawayJob {
  asnId?: string;
  sku?: string;
}
export function scanPutaway(st: WmsState, site: string, job: PutawayJob, text: string, now: number): Answer<PutawayJob> {
  const s = readScan(text);
  const keep = (say: string): Answer<PutawayJob> => ({ state: job, ok: false, say });
  if (s.kind === 'nothing') return keep('Nothing was read. Scan again.');
  if (s.kind === 'code') {
    const hits = dockAt(st, site).filter((d) => same(d.sku, s.code));
    if (!hits.length) return keep(`No pallet of ${s.code} is waiting at the dock.`);
    if (new Set(hits.map((d) => d.customerId)).size > 1) return keep(`More than one customer has ${s.code} at the dock. Choose the pallet from the list.`);
    return { state: { asnId: hits[0].asnId, sku: hits[0].sku }, ok: true, say: `${hits[0].sku} for ${st.customers.get(hits[0].customerId)?.name}. Now scan its location.` };
  }
  if (!job.sku || !job.asnId) return keep('Scan the pallet first, then its location.');
  if (s.site && s.site !== site) return keep('That label is from another site.');
  if (!st.sites.get(site)?.locations.includes(s.location)) return keep(`This site has no location ${s.location}.`);
  const full = palletAt(st, site, s.location);
  if (full) return keep(`${s.location} already holds a pallet of ${full.sku}. Use an empty one.`);
  return { state: {}, ok: true, say: `${job.sku} put away in ${s.location}.`, event: { type: 'WMS_PUTAWAY', asnId: job.asnId, sku: job.sku, location: s.location, at: now } };
}

// ---------- pick ----------
export function scanPick(st: WmsState, pickId: string, text: string, now: number): Answer<WmsPallet | null> {
  const next = nextPick(st, pickId);
  const s = readScan(text);
  const keep = (say: string): Answer<WmsPallet | null> => ({ state: next, ok: false, say });
  if (!next) return keep('Nothing stored is left to pick for this list.');
  if (s.kind === 'nothing') return keep('Nothing was read. Scan again.');
  if (s.kind === 'code') return keep(`Scan the label at ${next.location}, where the pallet of ${next.sku} is.`);
  if (s.site && s.site !== next.site) return keep('That label is from another site.');
  if (s.location !== next.location) return keep(`Not ${s.location}: take the oldest first, from ${next.location}.`);
  return { state: next, ok: true, say: `${next.sku} picked from ${next.location}.`, event: { type: 'WMS_PICKED', pickId, sku: next.sku, location: next.location, at: now } };
}
