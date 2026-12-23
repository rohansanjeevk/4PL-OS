// Light warehouse for 3PL operators (#516), first slice: receiving against advance notices, putaway to locations, stock
// per customer per location, and storage billing per customer. The design and the slices still to come are in
// docs/WAREHOUSE.md. Built standalone-first; this slice is shown in the sandbox with practice customers.
//
//   site        locations as aisle, bay and level (A01-03-2), one pallet each (WMS_SITE_SET)
//   customer    a brand the warehouse stores for, its site and its rates: storage per pallet a day and handling per
//               pallet received (WMS_CUSTOMER_SET, admin only: the rates are what the customer is charged)
//   notice      an advance shipping notice: what a customer says is coming, by item, in pallets and units (WMS_ASN_SET)
//   received    what was counted in at the dock against a notice (WMS_RECEIVED); short and over are shown, never fixed
//               up. Received pallets wait at the dock until put away
//   putaway     one pallet from the dock to an empty location (WMS_PUTAWAY). A location holds one pallet and one
//               customer; a pallet can only be put away once it was received
//   stock       pallets and units per customer, item and location
//   storage     each day, the pallets a customer has in locations at the end of the day (UTC) is that day's pallet-days.
//   billing     A bill for a period is pallet-days × the storage rate plus pallets received × the handling rate. A
//               draft only: nothing is sent to a customer (rule 4), and every line says so in the sandbox (rule 8)
//
// A customer's view (customerView) holds only its own stock, notices and bill: never another customer's, and never a
// cost or margin (rule 11; this module records what customers are charged, not what anything costs).
import type { FamilyId } from './eventfamily';
import type { KernelEvent } from './types';

const D = 864e5;
export const WMS_NOTE = 'Practice warehouse: made-up customers, stock and rates. Draft bills only; nothing is sent.';

export interface WmsLine {
  sku: string;
  pallets: number;
  units: number;
}
export type WmsEvent =
  | { type: 'WMS_SITE_SET'; site: string; aisles: number; bays: number; levels: number; simulated?: boolean }
  | { type: 'WMS_CUSTOMER_SET'; customerId: string; name: string; site: string; storagePalletDayInr: number; inboundPalletInr: number; simulated?: boolean }
  | { type: 'WMS_ASN_SET'; asnId: string; customerId: string; ref: string; expectedAt: number; lines: WmsLine[]; simulated?: boolean }
  | { type: 'WMS_RECEIVED'; asnId: string; at: number; lines: WmsLine[]; note?: string }
  | { type: 'WMS_PUTAWAY'; asnId: string; sku: string; location: string; at: number };

/** Security-pack family of each WmsEvent (#487). */
export const WMS_EVENT_FAMILY: Record<WmsEvent['type'], FamilyId> = {
  WMS_SITE_SET: 'warehouse',
  WMS_CUSTOMER_SET: 'terms',
  WMS_ASN_SET: 'warehouse',
  WMS_RECEIVED: 'warehouse',
  WMS_PUTAWAY: 'warehouse',
};

export interface WmsCustomer {
  id: string;
  name: string;
  site: string;
  storagePalletDayInr: number;
  inboundPalletInr: number;
  simulated: boolean;
}
export interface WmsAsn {
  asnId: string;
  customerId: string;
  ref: string;
  expectedAt: number;
  lines: WmsLine[];
  received?: { at: number; lines: WmsLine[]; by: string; note?: string };
  /** pallets put away, per item */
  putAway: Record<string, number>;
  status: 'expected' | 'received' | 'stored';
  simulated: boolean;
}
export interface WmsPallet {
  location: string;
  customerId: string;
  sku: string;
  units: number;
  asnId: string;
  at: number;
}
export interface WmsState {
  sites: Map<string, { aisles: number; bays: number; levels: number; locations: string[] }>;
  customers: Map<string, WmsCustomer>;
  asns: Map<string, WmsAsn>;
  /** location → the pallet in it */
  pallets: Map<string, WmsPallet>;
  /** events refused by the rules above, with the reason, so a screen can say why something did not happen */
  refused: { type: string; reason: string }[];
}

const loc = (a: number, b: number, l: number) => `A${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}-${l}`;
export function siteLocations(aisles: number, bays: number, levels: number): string[] {
  const out: string[] = [];
  for (let a = 1; a <= aisles; a++) for (let b = 1; b <= bays; b++) for (let l = 1; l <= levels; l++) out.push(loc(a, b, l));
  return out;
}
const goodLines = (ls: unknown): ls is WmsLine[] =>
  Array.isArray(ls) && ls.length > 0 && ls.length <= 200 && ls.every((x) => x && typeof x.sku === 'string' && x.sku.length > 0 && x.sku.length <= 60 && Number.isInteger(x.pallets) && x.pallets >= 0 && x.pallets <= 1000 && Number.isFinite(x.units) && x.units >= 0);
const sum = (ls: WmsLine[], sku: string, k: 'pallets' | 'units') => ls.filter((x) => x.sku === sku).reduce((a, x) => a + x[k], 0);

/** The warehouse as the log tells it, as of `asOf` (default: everything). */
export function projectWms(events: readonly KernelEvent[], asOf = Infinity): WmsState {
  const st: WmsState = { sites: new Map(), customers: new Map(), asns: new Map(), pallets: new Map(), refused: [] };
  const no = (type: string, reason: string) => st.refused.push({ type, reason });
  // events written in the same millisecond can come back in any order (a batch, the practice loader): within one
  // millisecond, apply them in the order the rules need: site, customer, notice, receipt, putaway
  const rank: Record<string, number> = { WMS_SITE_SET: 0, WMS_CUSTOMER_SET: 1, WMS_ASN_SET: 2, WMS_RECEIVED: 3, WMS_PUTAWAY: 4 };
  const ordered = events.filter((e) => e.type.startsWith('WMS_')).map((e, i) => ({ e, i })).sort((a, b) => a.e.recordedAt - b.e.recordedAt || rank[a.e.type] - rank[b.e.type] || a.i - b.i).map((x) => x.e);
  for (const raw of ordered) {
    const e = raw as KernelEvent & WmsEvent;
    if (e.type === 'WMS_SITE_SET') {
      const ok = [e.aisles, e.bays, e.levels].every((n) => Number.isInteger(n) && n >= 1) && e.aisles <= 50 && e.bays <= 99 && e.levels <= 9;
      if (!ok) { no(e.type, 'a site needs 1 to 50 aisles, 1 to 99 bays and 1 to 9 levels'); continue; }
      st.sites.set(e.site, { aisles: e.aisles, bays: e.bays, levels: e.levels, locations: siteLocations(e.aisles, e.bays, e.levels) });
    } else if (e.type === 'WMS_CUSTOMER_SET') {
      if (!(e.storagePalletDayInr >= 0 && e.inboundPalletInr >= 0) || !e.name?.trim()) { no(e.type, 'a customer needs a name and rates of zero or more'); continue; }
      st.customers.set(e.customerId, { id: e.customerId, name: e.name.trim().slice(0, 80), site: e.site, storagePalletDayInr: e.storagePalletDayInr, inboundPalletInr: e.inboundPalletInr, simulated: !!e.simulated });
    } else if (e.type === 'WMS_ASN_SET') {
      if (!st.customers.has(e.customerId)) { no(e.type, 'no such customer'); continue; }
      if (!goodLines(e.lines)) { no(e.type, 'a notice needs lines of items with whole pallets'); continue; }
      const prev = st.asns.get(e.asnId);
      if (prev && (prev.customerId !== e.customerId || prev.received)) { no(e.type, 'a notice cannot change once received or move to another customer'); continue; }
      st.asns.set(e.asnId, { asnId: e.asnId, customerId: e.customerId, ref: String(e.ref ?? '').slice(0, 60), expectedAt: e.expectedAt, lines: e.lines, putAway: {}, status: 'expected', simulated: !!e.simulated });
    } else if (e.type === 'WMS_RECEIVED') {
      const a = st.asns.get(e.asnId);
      if (!a) { no(e.type, 'no such notice'); continue; }
      if (a.received) { no(e.type, 'already received'); continue; }
      if (!goodLines(e.lines) || !Number.isFinite(e.at) || e.at > raw.recordedAt || e.at > asOf) { no(e.type, 'a receipt needs counted lines and a time not in the future'); continue; }
      a.received = { at: e.at, lines: e.lines, by: raw.actor, ...(e.note ? { note: e.note.slice(0, 200) } : {}) };
      a.status = 'received';
    } else if (e.type === 'WMS_PUTAWAY') {
      if (e.at > asOf) continue;
      const a = st.asns.get(e.asnId);
      if (!a?.received) { no(e.type, 'the notice has not been received'); continue; }
      const c = st.customers.get(a.customerId)!;
      const site = st.sites.get(c.site);
      if (!site?.locations.includes(e.location)) { no(e.type, `no location ${e.location} at the customer's site`); continue; }
      if (st.pallets.has(e.location)) { no(e.type, `${e.location} already holds a pallet`); continue; }
      const got = sum(a.received.lines, e.sku, 'pallets');
      const done = a.putAway[e.sku] ?? 0;
      if (done >= got) { no(e.type, `every received pallet of ${e.sku} is already put away`); continue; }
      if (!Number.isFinite(e.at) || e.at < a.received.at) { no(e.type, 'a pallet is put away after it is received'); continue; }
      const units = got ? Math.round(sum(a.received.lines, e.sku, 'units') / got) : 0;
      a.putAway[e.sku] = done + 1;
      st.pallets.set(e.location, { location: e.location, customerId: a.customerId, sku: e.sku, units, asnId: a.asnId, at: e.at });
      if (a.received.lines.every((l) => (a.putAway[l.sku] ?? 0) >= sum(a.received!.lines, l.sku, 'pallets'))) a.status = 'stored';
    }
  }
  return st;
}

/** What was received against a notice that differs from it, by item. */
export function asnDifferences(a: WmsAsn): { sku: string; expected: number; received: number }[] {
  if (!a.received) return [];
  const skus = [...new Set([...a.lines, ...a.received.lines].map((l) => l.sku))].sort();
  return skus.map((sku) => ({ sku, expected: sum(a.lines, sku, 'pallets'), received: sum(a.received!.lines, sku, 'pallets') })).filter((d) => d.expected !== d.received);
}
/** Pallets received and not yet put away, per notice and item. */
export function atDock(st: WmsState, customerId?: string): { asnId: string; customerId: string; sku: string; pallets: number }[] {
  const out: { asnId: string; customerId: string; sku: string; pallets: number }[] = [];
  for (const a of st.asns.values()) {
    if (!a.received || (customerId && a.customerId !== customerId)) continue;
    for (const sku of [...new Set(a.received.lines.map((l) => l.sku))]) {
      const left = sum(a.received.lines, sku, 'pallets') - (a.putAway[sku] ?? 0);
      if (left > 0) out.push({ asnId: a.asnId, customerId: a.customerId, sku, pallets: left });
    }
  }
  return out;
}
/** An empty location for a customer's pallet: next to its own pallets where there is room, else the first empty one. */
export function suggestLocation(st: WmsState, customerId: string): string | null {
  const c = st.customers.get(customerId);
  const site = c && st.sites.get(c.site);
  if (!site) return null;
  const own = [...st.pallets.values()].filter((p) => p.customerId === customerId).map((p) => p.location.slice(0, 3));
  const aisle = own.length ? own.sort((x, y) => own.filter((v) => v === y).length - own.filter((v) => v === x).length)[0] : null;
  const empty = site.locations.filter((l) => !st.pallets.has(l));
  return (aisle && empty.find((l) => l.startsWith(aisle))) || empty[0] || null;
}
/** A customer's stock: pallets and units per item and location. */
export function stockOf(st: WmsState, customerId: string) {
  return [...st.pallets.values()].filter((p) => p.customerId === customerId).sort((a, b) => a.sku.localeCompare(b.sku) || a.location.localeCompare(b.location));
}

/** A read-only practice suggestion, not a reservation, pick or dispatch. */
export function practiceFifoPicks(workspace: 'sandbox' | 'live', st: WmsState, customerId: string, lines: readonly { sku: string; pallets: number }[], now: number) {
  if (workspace !== 'sandbox') throw new Error('Practice picks are available only in the sandbox.');
  const customer = st.customers.get(customerId);
  if (!customer?.simulated) throw new Error('Select a simulated warehouse customer.');
  if (!Number.isFinite(now) || !Array.isArray(lines) || !lines.length || lines.length > 200) throw new Error('Enter a time and one to 200 requested items.');
  const wanted = new Map<string, number>();
  for (const line of lines) {
    if (!line || typeof line.sku !== 'string' || !line.sku.trim() || line.sku !== line.sku.trim() || line.sku.length > 60 || !Number.isSafeInteger(line.pallets) || line.pallets < 1 || line.pallets > 1000) throw new Error('Each item needs a SKU and 1 to 1000 whole pallets.');
    const n = (wanted.get(line.sku) ?? 0) + line.pallets;
    if (n > 1000) throw new Error('At most 1000 pallets may be requested per item.');
    wanted.set(line.sku, n);
  }
  const items = [...wanted].map(([sku, requested]) => {
    const available = [...st.pallets.values()].filter(p => {
      const asn = st.asns.get(p.asnId);
      return p.customerId === customerId && p.sku === sku && Number.isFinite(p.at) && p.at <= now && asn?.simulated && asn.customerId === customerId;
    }).sort((a, b) => a.at - b.at || a.location.localeCompare(b.location));
    const selected = available.slice(0, requested);
    return { sku, requested, picks: selected.map(p => ({ location: p.location, asnId: p.asnId, putAwayAt: p.at })), short: Math.max(0, requested - selected.length) };
  });
  return { customerId, simulated: true as const, reserved: false as const, items };
}

const dayStart = (t: number) => Math.floor(t / D) * D;
export interface WmsBillLine {
  what: 'storage' | 'inbound';
  label: string;
  qty: number;
  unit: string;
  rateInr: number;
  amountInr: number;
}
export interface WmsBill {
  customerId: string;
  from: number;
  to: number;
  lines: WmsBillLine[];
  totalInr: number;
  draft: true;
  simulated: boolean;
}
/** Pallet-days a customer had in storage over [from, to): each day's pallets in locations at the end of the day. */
export function palletDays(events: readonly KernelEvent[], customerId: string, from: number, to: number): number {
  let total = 0;
  for (let d = dayStart(from); d < to; d += D) {
    const end = Math.min(d + D, to) - 1;
    if (end < from) continue;
    total += [...projectWms(events, end).pallets.values()].filter((p) => p.customerId === customerId).length;
  }
  return total;
}
/** A customer's draft bill for [from, to): storage by pallet-day and handling by pallet received. */
export function wmsBill(events: readonly KernelEvent[], customerId: string, from: number, to: number): WmsBill {
  const st = projectWms(events);
  const c = st.customers.get(customerId);
  if (!c) throw new Error('No such warehouse customer.');
  const pd = palletDays(events, customerId, from, to);
  const inPallets = [...st.asns.values()].filter((a) => a.customerId === customerId && a.received && a.received.at >= from && a.received.at < to).reduce((n, a) => n + a.received!.lines.reduce((m, l) => m + l.pallets, 0), 0);
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const lines: WmsBillLine[] = [
    { what: 'storage', label: 'Storage', qty: pd, unit: 'pallet-days', rateInr: c.storagePalletDayInr, amountInr: r2(pd * c.storagePalletDayInr) },
    { what: 'inbound', label: 'Receiving and putaway', qty: inPallets, unit: 'pallets', rateInr: c.inboundPalletInr, amountInr: r2(inPallets * c.inboundPalletInr) },
  ];
  return { customerId, from, to, lines, totalInr: r2(lines.reduce((a, l) => a + l.amountInr, 0)), draft: true, simulated: c.simulated };
}

/** Everything a warehouse customer may see: its own stock, notices and draft bill. Nothing of other customers. */
export function customerView(events: readonly KernelEvent[], customerId: string, from: number, to: number) {
  const st = projectWms(events);
  const c = st.customers.get(customerId);
  if (!c) throw new Error('No such warehouse customer.');
  return {
    customer: { id: c.id, name: c.name },
    stock: stockOf(st, customerId).map(({ location, sku, units, at }) => ({ location, sku, units, since: at })),
    notices: [...st.asns.values()].filter((a) => a.customerId === customerId).map((a) => ({ ref: a.ref, expectedAt: a.expectedAt, status: a.status, differences: asnDifferences(a) })),
    bill: wmsBill(events, customerId, from, to),
  };
}

/** Practice data for the sandbox: one site and two made-up customers with notices received, put away and still
 *  expected over the last three weeks. Refuses outside the sandbox (rule 6). Payloads for `record()`. */
export function sampleWms(o: { canSimulate: boolean; now: number }): WmsEvent[] {
  if (!o.canSimulate) throw new Error('Practice warehouse data is for the sandbox only.');
  const site = 'PRACTICE-WH-BHW';
  const ev: WmsEvent[] = [
    { type: 'WMS_SITE_SET', site, aisles: 2, bays: 10, levels: 3, simulated: true },
    { type: 'WMS_CUSTOMER_SET', customerId: 'wc-lumen', name: 'Lumen Home (practice)', site, storagePalletDayInr: 28, inboundPalletInr: 150, simulated: true },
    { type: 'WMS_CUSTOMER_SET', customerId: 'wc-kiran', name: 'Kiran Foods (practice)', site, storagePalletDayInr: 32, inboundPalletInr: 120, simulated: true },
  ];
  const day0 = dayStart(o.now);
  const plan = [
    { c: 'wc-lumen', aisle: 1, notices: [{ ago: 20, lines: [{ sku: 'LAMP-200', pallets: 4, units: 160 }, { sku: 'RUG-140', pallets: 2, units: 40 }] }, { ago: 9, lines: [{ sku: 'LAMP-200', pallets: 3, units: 120 }], short: 1 }, { ago: -2, lines: [{ sku: 'SOFA-3S', pallets: 5, units: 10 }] }] },
    { c: 'wc-kiran', aisle: 2, notices: [{ ago: 15, lines: [{ sku: 'RICE-25KG', pallets: 6, units: 240 }] }, { ago: 4, lines: [{ sku: 'OIL-15L', pallets: 3, units: 180 }, { sku: 'RICE-25KG', pallets: 2, units: 80 }] }, { ago: -1, lines: [{ sku: 'DAL-30KG', pallets: 4, units: 160 }] }] },
  ];
  for (const p of plan) {
    let slot = 0;
    p.notices.forEach((n, i) => {
      const asnId = `asn-${p.c}-${i + 1}`;
      const expectedAt = day0 - n.ago * D + 10 * 3600_000;
      ev.push({ type: 'WMS_ASN_SET', asnId, customerId: p.c, ref: `PRACTICE-ASN-${p.c.slice(3).toUpperCase()}-${i + 1}`, expectedAt, lines: n.lines, simulated: true });
      if (n.ago <= 0) return; // still expected
      const at = expectedAt + 2 * 3600_000;
      const counted = n.lines.map((l, j) => (j === 0 && n.short ? { ...l, pallets: l.pallets - n.short, units: Math.round((l.units * (l.pallets - n.short)) / l.pallets) } : l));
      ev.push({ type: 'WMS_RECEIVED', asnId, at, lines: counted, ...(n.short ? { note: 'Practice: one pallet short on arrival' } : {}) });
      // the most recent receipt keeps two pallets at the dock to put away
      const keep = i === p.notices.length - 2 ? 2 : 0;
      const all = counted.flatMap((l) => Array.from({ length: l.pallets }, () => l.sku));
      all.slice(0, all.length - keep).forEach((sku, k) => {
        slot++;
        ev.push({ type: 'WMS_PUTAWAY', asnId, sku, location: loc(p.aisle, Math.ceil(slot / 3), ((slot - 1) % 3) + 1), at: at + (k + 1) * 600_000 });
      });
    });
  }
  return ev;
}
