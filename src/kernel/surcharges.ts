// Fuel surcharge and extra charges in carrier contracts (#387).
//
// Road freight rates in India move with diesel, and carriers bill extras: detention, loading and unloading,
// extra delivery stops, tolls. Both sit on the carrier's rate card (RATECARD_PUBLISHED, versioned, admin only),
// so freight audit can tell a fair surcharge from an unfair one:
//
//   fuel clause      base diesel price (₹ per litre), the change step (₹ per litre) and the percentage per step.
//                    Steps are whole steps: a price 2.9 steps above the base gives 2 steps. Below the base there is
//                    no surcharge and no credit. The percentage applies to the leg's base freight from the card.
//                    A card with a clause has no flat fuel charge: the clause replaces it
//   diesel price     one price per week, entered by hand or imported from a sheet (DIESEL_PRICE_SET; no feed).
//                    A week starts on Monday at 00:00 India time. The price used is the one for the week the leg
//                    was picked up in; with none for that week, a fuel charge needs evidence
//   extras           a catalogue per card: the charge, its unit (per shipment, per hour, per extra stop, per tonne),
//                    the rate and, for detention, the free hours. Detention is time on site at the delivery dock,
//                    release less arrival from the dock's gate times (docks.ts), beyond the free hours, charged per
//                    started hour; the site's own free time is used when the card gives none. An extra stop is
//                    each stop after the first, from the leg's `stops` detail
//
// A charge on an invoice that is in neither the card nor its catalogue is flagged by the audit with what the card
// does allow. Client billing passes approved carrier charges through to a client whose contract says so
// (`ClientTerms.passThrough`), at what the carrier billed and the audit accepted.
import type { ShipmentState } from './types';
import type { Ccy } from './orders';
import type { DockState } from './docks';
import { sacFor, type InvoiceLineOut } from './billing';
import { CHARGE_LABEL, conv, money, type ChargeCode, type InvoiceState, type RateCard } from './audit';
import { missingFields, sheetDate, toRecords, type RowError, type SheetMapping } from './sheets';
import { LOC, canonicalRef } from './ref';
import { resolveLocation } from './intake';
import type { FamilyId } from './eventfamily';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;

// ---------- the contract terms ----------
export interface FuelClause {
  /** diesel price the base freight was agreed at, ₹ per litre */
  baseInrPerL: number;
  /** ₹ per litre for each step */
  stepInr: number;
  /** % of base freight for each whole step above the base */
  pctPerStep: number;
}
export type ExtraUnit = 'shipment' | 'container' | 'hour' | 'stop' | 'tonne';
export const EXTRA_UNIT_LABEL: Record<ExtraUnit, string> = { shipment: 'per shipment', container: 'per container', hour: 'per hour past free time', stop: 'per extra stop', tonne: 'per tonne' };
export interface ExtraCharge {
  code: ChargeCode;
  unit: ExtraUnit;
  rate: number;
  ccy: Ccy;
  /** for detention: hours on site before it starts */
  freeH?: number;
  /** when the charge is allowed, in the contract's words */
  note?: string;
}
/** The charges a catalogue may hold: not base freight, tax or the fuel clause's own line. */
export const EXTRA_CODES: ChargeCode[] = ['DETENTION', 'LOADING', 'UNLOADING', 'STOP', 'TOLL', 'DOC', 'OTHER', 'ETS', 'FUELEU'];

const fin = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function fuelErrors(f: FuelClause): string[] {
  const out: string[] = [];
  if (!fin(f.baseInrPerL, 1, 1000)) out.push('The base diesel price is ₹ per litre, between 1 and 1,000.');
  if (!fin(f.stepInr, 0.01, 100)) out.push('The step is ₹ per litre, more than 0 and at most 100.');
  if (!fin(f.pctPerStep, 0.01, 50)) out.push('The percentage per step is more than 0 and at most 50.');
  return out;
}
export function extraErrors(x: ExtraCharge): string[] {
  const out: string[] = [];
  const name = CHARGE_LABEL[x.code] ?? x.code;
  if (!EXTRA_CODES.includes(x.code)) out.push(`${name} cannot be an extra charge.`);
  if (!fin(x.rate, 0, 1e7)) out.push(`${name}: the rate is a number of 0 or more.`);
  if (!(x.unit in EXTRA_UNIT_LABEL)) out.push(`${name}: unknown unit.`);
  if (x.unit === 'hour' && x.code !== 'DETENTION') out.push(`${name}: only detention is charged by the hour.`);
  if (x.code === 'DETENTION' && x.unit !== 'hour') out.push('Detention is charged per hour past free time.');
  if (x.freeH != null && !fin(x.freeH, 0, 240)) out.push(`${name}: free hours are between 0 and 240.`);
  return out;
}
/** Problems with a card's fuel clause and catalogue, in words; a card with any is not published. */
export function termsErrors(card: Pick<RateCard, 'fuel' | 'extras'>): string[] {
  const out = card.fuel ? fuelErrors(card.fuel) : [];
  const seen = new Set<string>();
  for (const x of card.extras ?? []) {
    out.push(...extraErrors(x));
    if (seen.has(x.code)) out.push(`${CHARGE_LABEL[x.code] ?? x.code} is listed twice.`);
    seen.add(x.code);
  }
  return out;
}

// ---------- diesel prices ----------
export interface DieselPrice {
  /** Monday 00:00 India time */
  weekStart: number;
  inrPerL: number;
  /** a place's own price (#407, the should-cost estimate); absent for the one weekly price the fuel clauses use */
  place?: string;
}
export interface DieselEntry extends DieselPrice {
  by: string;
  at: number;
  source: string;
}
export type SurchargeEvent = { type: 'DIESEL_PRICE_SET'; prices: DieselPrice[]; source: string };

/** Security-pack family of each SurchargeEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SURCHARGE_EVENT_FAMILY: Record<SurchargeEvent['type'], FamilyId> = {
  DIESEL_PRICE_SET: 'audit',
};

/** The Monday 00:00 India time of the week holding `t`. */
export function weekStart(t: number): number {
  const local = t + IST;
  const day0 = Math.floor(local / D) * D;
  const dow = (new Date(day0).getUTCDay() + 6) % 7; // Monday 0
  return day0 - dow * D - IST;
}
export const weekLabel = (ws: number) => new Date(ws + IST).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const okDiesel = (p: DieselPrice) => fin(p.inrPerL, 1, 1000) && fin(p.weekStart, 0, 4e12) && weekStart(p.weekStart) === p.weekStart;

/** The price in force per week: the latest entry for each week wins. A place's own price (#407) is not this one. */
export function projectDiesel(events: Iterable<{ type: string; actor: string; recordedAt: number }>): Map<number, DieselEntry> {
  const m = new Map<number, DieselEntry>();
  for (const e of events) {
    if (e.type !== 'DIESEL_PRICE_SET') continue;
    const x = e as typeof e & Partial<SurchargeEvent>;
    for (const p of x.prices ?? []) if (okDiesel(p) && !p.place) m.set(p.weekStart, { weekStart: p.weekStart, inrPerL: p.inrPerL, by: e.actor, at: e.recordedAt, source: String(x.source ?? 'hand').slice(0, 120) });
  }
  return m;
}
/** Prices for one place and week (#407), keyed `place|weekStart`; the should-cost estimate prefers one at the trip's start. */
export function projectPlaceDiesel(events: Iterable<{ type: string; actor: string; recordedAt: number }>): Map<string, DieselEntry & { place: string }> {
  const m = new Map<string, DieselEntry & { place: string }>();
  for (const e of events) {
    if (e.type !== 'DIESEL_PRICE_SET') continue;
    const x = e as typeof e & Partial<SurchargeEvent>;
    for (const p of x.prices ?? []) if (okDiesel(p) && typeof p.place === 'string' && p.place) m.set(`${p.place}|${p.weekStart}`, { weekStart: p.weekStart, inrPerL: p.inrPerL, place: p.place, by: e.actor, at: e.recordedAt, source: String(x.source ?? 'hand').slice(0, 120) });
  }
  return m;
}
export const dieselFor = (prices: Map<number, DieselPrice>, t: number) => prices.get(weekStart(t));
/** The diesel price for a leg priced ahead (#1390): the week's own price, or, when that week has none yet and has not
 *  passed by `now`, the latest earlier price on record, flagged as an estimate. A week that has passed never borrows a
 *  price: the freight audit judges it only on that week's own price. */
export function dieselAhead(prices: Map<number, DieselPrice>, t: number, now: number): { price: DieselPrice; estimate: boolean } | null {
  const own = dieselFor(prices, t);
  if (own) return { price: own, estimate: false };
  const ws = weekStart(t);
  if (ws < weekStart(now)) return null;
  let best: DieselPrice | undefined;
  for (const p of prices.values()) if (p.weekStart < ws && (!best || p.weekStart > best.weekStart)) best = p;
  return best ? { price: best, estimate: true } : null;
}

// ---------- the fuel surcharge ----------
export interface Surcharge {
  steps: number;
  pct: number;
  amount: number;
}
/** Whole steps above the base; below the base, nothing. */
export function fuelSurcharge(f: FuelClause, dieselInrPerL: number, baseFreight: number): Surcharge {
  const steps = dieselInrPerL > f.baseInrPerL ? Math.floor((dieselInrPerL - f.baseInrPerL) / f.stepInr + 1e-9) : 0;
  const pct = +(steps * f.pctPerStep).toFixed(4);
  return { steps, pct, amount: Math.round(baseFreight * pct) / 100 };
}

// ---------- dock gate times ----------
export interface Gate {
  site: string;
  arrivedAt?: number;
  releasedAt?: number;
  /** the site's own free time, hours */
  siteFreeH?: number;
}
/** Gate times per shipment from the dock appointments (one live appointment per shipment). */
export function gatesFrom(st: DockState): Map<string, Gate> {
  const m = new Map<string, Gate>();
  for (const a of st.appts) {
    if (a.status === 'cancelled') continue;
    m.set(a.sid, { site: a.site, arrivedAt: a.arrivedAt, releasedAt: a.releasedAt, siteFreeH: st.setup.get(a.site)?.freeH });
  }
  return m;
}

// ---------- what the contract allows on one leg ----------
export interface ExtraExpected {
  code: ChargeCode;
  amount: number;
  ccy: Ccy;
  why: string;
  /** set when the amount rests on an assumption (#1390): what was assumed, in words */
  estimate?: string;
}
export interface ExtrasOut {
  expected: ExtraExpected[];
  missing: ChargeCode[];
}
type Leg = ShipmentState['legs'][number];

/** The fuel line for a leg whose card has a clause, or the reason it cannot be worked out yet. */
/** The fuel line for a leg whose card has a clause, or the reason it cannot be worked out yet. With `aheadFrom` (a price
 *  worked out before the leg runs, as a booking is), a week with no diesel price yet uses the latest one, as an estimate. */
export function fuelLine(card: RateCard, leg: Leg, baseFreight: number, prices: Map<number, DieselPrice>, aheadFrom?: number): ExtraExpected | null {
  const f = card.fuel;
  if (!f) return null;
  const first = leg.milestones[0];
  const t = first?.act ?? first?.plannedAt;
  if (t == null) return null;
  const got = aheadFrom != null ? dieselAhead(prices, t, aheadFrom) : (p0 => (p0 ? { price: p0, estimate: false } : null))(dieselFor(prices, t));
  if (!got) return null;
  const p = got.price;
  const s = fuelSurcharge(f, p.inrPerL, baseFreight);
  return {
    code: 'FUEL',
    amount: s.amount,
    ccy: card.ccy,
    ...(got.estimate ? { estimate: `Fuel is an estimate at the diesel price of the week of ${weekLabel(p.weekStart)}: the week of ${weekLabel(weekStart(t))} has no price yet.` } : {}),
    why: `Fuel clause v${card.version}: diesel ₹${p.inrPerL}/L in the week of ${weekLabel(p.weekStart)}${got.estimate ? ` (the latest on record; the week of ${weekLabel(weekStart(t))} has none yet, so this is an estimate)` : ''} against a base of ₹${f.baseInrPerL}/L, ${s.steps} whole step${s.steps === 1 ? '' : 's'} of ₹${f.stepInr} × ${f.pctPerStep}% = ${s.pct}% of base freight ${money(baseFreight, card.ccy)}${s.steps === 0 ? ' (no surcharge at or below the base; no credit)' : ''}`,
  };
}

/** The catalogue's charges for one leg, from our own events; a charge whose evidence is not in yet is listed as missing. */
export function extrasFor(card: RateCard, s: ShipmentState, leg: Leg, gates: Map<string, Gate> | undefined, units = 1): ExtrasOut {
  const out: ExtrasOut = { expected: [], missing: [] };
  for (const x of card.extras ?? []) {
    const name = CHARGE_LABEL[x.code] ?? x.code;
    const head = `Contract extra v${card.version}: ${name} ${money(x.rate, x.ccy)} ${EXTRA_UNIT_LABEL[x.unit]}`;
    if (x.unit === 'shipment') out.expected.push({ code: x.code, amount: x.rate, ccy: x.ccy, why: head });
    else if (x.unit === 'container') {
      // less than a container load has no container of its own (`units` 0), so a per-container charge does not apply (#1034)
      if (units > 0) out.expected.push({ code: x.code, amount: Math.round(x.rate * units * 100) / 100, ccy: x.ccy, why: `${head}${units > 1 ? ` × ${units}` : ''}${x.note ? ` (${x.note})` : ''}` });
    } else if (x.unit === 'tonne') {
      const t = s.plan.weightKg / 1000;
      out.expected.push({ code: x.code, amount: Math.round(x.rate * t * 100) / 100, ccy: x.ccy, why: `${head} × ${t.toLocaleString('en-IN', { maximumFractionDigits: 3 })} t` });
    } else if (x.unit === 'stop') {
      const n = Number(leg.details?.stops);
      if (!Number.isFinite(n) || n < 1) {
        out.missing.push(x.code);
        continue;
      }
      const extra = Math.max(0, Math.floor(n) - 1);
      out.expected.push({ code: x.code, amount: x.rate * extra, ccy: x.ccy, why: `${head}: ${Math.floor(n)} stops on the leg, ${extra} after the first` });
    } else if (x.unit === 'hour') {
      const g = gates?.get(s.id);
      if (!g || g.site !== leg.to || g.arrivedAt == null || g.releasedAt == null) {
        out.missing.push(x.code);
        continue;
      }
      const free = x.freeH ?? g.siteFreeH ?? 0;
      const onSite = (g.releasedAt - g.arrivedAt) / H;
      const hours = Math.max(0, Math.ceil(onSite - free - 1e-9));
      out.expected.push({ code: x.code, amount: hours * x.rate, ccy: x.ccy, why: `${head}: on site ${onSite.toFixed(1)} h (gate arrival to release, from the dock's gate times), ${free} h free${x.freeH == null ? ' (the site’s free time)' : ''} → ${hours} chargeable h` });
    }
  }
  return out;
}

/** What a card allows, in words, for the audit's "no contract basis" evidence. */
export function allowedText(card: Pick<RateCard, 'version' | 'charges' | 'fuel' | 'extras'>): string {
  const names = new Set<string>(['base freight']);
  if (card.fuel) names.add('a fuel surcharge by its diesel clause');
  for (const c of card.charges) if (!(card.fuel && c.code === 'FUEL')) names.add((CHARGE_LABEL[c.code] ?? c.code).toLowerCase());
  for (const x of card.extras ?? []) names.add(`${(CHARGE_LABEL[x.code] ?? x.code).toLowerCase()} ${EXTRA_UNIT_LABEL[x.unit]}${x.freeH != null ? ` (${x.freeH} h free)` : ''}`);
  return `rate card v${card.version} allows ${[...names].join(', ')}`;
}

// ---------- diesel prices from a sheet ----------
/** Rows of weekly diesel prices. A date anywhere in a week stands for that week; a second row for a week is an error. */
export function readDiesel(rows: string[][], m: SheetMapping): { prices: DieselPrice[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = missingFields(m, 'diesel');
  if (miss.length) return { prices: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const out = new Map<number | string, DieselPrice>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '') : '');
    const t = sheetDate(g('week'), 'Asia/Kolkata');
    const v = Number(g('price').replace(/[,\s₹]/g, '').replace(/(inr|\/l|per litre|\/litre)$/i, ''));
    const err: string[] = [];
    if (t == null) err.push(`unreadable date "${g('week')}"`);
    if (!(v >= 1 && v <= 1000)) err.push(`price "${g('price')}" is not ₹ per litre between 1 and 1,000`);
    if (err.length || t == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const ws = weekStart(t);
    // an optional place (#407): that place's own price for the should-cost estimate, not the fuel clauses' price
    const placeText = g('place').trim();
    const place = placeText ? resolveLocation(placeText) : undefined;
    if (placeText && !place) {
      errors.push({ row, msg: `unknown place "${placeText}"` });
      continue;
    }
    const key = place ? `${place}|${ws}` : ws;
    if (out.has(key)) {
      errors.push({ row, msg: `a second price for the week of ${weekLabel(ws)}${place ? ` at ${LOC[place]?.name ?? place}` : ''}` });
      continue;
    }
    out.set(key, place ? { weekStart: ws, inrPerL: v, place } : { weekStart: ws, inrPerL: v });
  }
  return { prices: [...out.values()].sort((a, b) => a.weekStart - b.weekStart || (a.place ?? '').localeCompare(b.place ?? '')), errors, rows: records.length };
}

/** Sample weekly prices for the sandbox (the screen gates the button on canSimulate). */
export function sampleDieselRows(now: number, weeks = 12, seed = 1): string[][] {
  const rows: string[][] = [['Week', 'Diesel ₹ per litre']];
  let p = 89.6 + (seed % 5) * 0.3;
  for (let i = weeks - 1; i >= 0; i--) {
    const ws = weekStart(now - i * 7 * D);
    p = Math.round((p + Math.sin(i * 1.7 + seed) * 0.9) * 100) / 100;
    rows.push([new Date(ws + IST).toISOString().slice(0, 10).split('-').reverse().join('-'), String(p)]);
  }
  return rows;
}

// ---------- passing carrier charges through to a client ----------
/** The codes a client's contract may pass through. */
export const PASS_CODES: ChargeCode[] = ['FUEL', 'DETENTION', 'LOADING', 'UNLOADING', 'STOP', 'TOLL'];
const PASSED: ReadonlySet<string> = new Set(['ok', 'under', 'accepted']);

/**
 * Invoice lines passing approved carrier charges through to a client: for each of the client's shipments delivered
 * before `to`, each charge of a passed-through kind on an approved or exported carrier invoice that the audit
 * matched to the contract (or a person accepted), at what the carrier billed. One line per shipment and kind; the
 * line id (`<shipment>:pass:<code>`) marks it billed, so it goes on one client invoice only.
 */
export function passThroughLines(
  carrierInvoices: InvoiceState[],
  clientId: string,
  codes: ReadonlySet<string>,
  to: number,
  shipOf: (sid: string) => ShipmentState | undefined,
  billed: Map<string, string>,
): InvoiceLineOut[] {
  if (!codes.size) return [];
  const sum = new Map<string, { s: ShipmentState; code: ChargeCode; inr: number }>();
  for (const inv of carrierInvoices) {
    if (inv.status !== 'Approved' && inv.status !== 'Exported') continue;
    for (const m of inv.matches) {
      if (!m.shipmentId || !codes.has(m.code) || !PASSED.has(m.status)) continue;
      const s = shipOf(m.shipmentId);
      if (!s || canonicalRef('client', s.plan.clientId) !== clientId || s.actualDelivery == null || s.actualDelivery >= to) continue;
      const id = `${s.id}:pass:${m.code}`;
      if (billed.has(id)) continue;
      const row = sum.get(id) ?? { s, code: m.code, inr: 0 };
      row.inr += conv(m.amount, inv.ccy, 'INR');
      sum.set(id, row);
    }
  }
  return [...sum].map(([id, r]) => ({
    shipmentId: id,
    ref: r.s.plan.ref,
    deliveredAt: r.s.actualDelivery!,
    amountInr: Math.round(r.inr * 100) / 100,
    how: `${CHARGE_LABEL[r.code]}, passed through under your contract`,
    ...sacFor(r.s), // the shipment's SAC code and road flag (#384): a carrier charge passed through is taxed as the freight is
  }));
}
