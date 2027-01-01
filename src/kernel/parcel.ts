// Parcel carriers (#698): parcel services in master data, rate shopping, labels and manifests, and the parcel invoice
// audit. Small shipments go by courier on a published rate sheet rather than on a truck, container or air booking.
//
//   services      a carrier's service (carrier + service name) with zones by pincode or postcode prefix, weight slabs per
//                 zone, the volumetric divisor, weight rounding, fuel and COD surcharges and the delivery-time promise per
//                 zone. Read from one flat rate sheet through the spreadsheet import (`PARCEL_RATE_FIELDS`, one row per
//                 carrier, service, zone and slab) and published by an admin as `PARCEL_SERVICE_PUBLISHED`, like a rate
//                 card. A new publish is the next version; a parcel keeps the version it was booked on, and its invoice is
//                 audited against that version. Sample sheets exist for the sandbox only and are marked sample; the live
//                 workspace ignores a service published as sample.
//   rate shopping every service priced for the same parcel: chargeable weight is the larger of actual and volumetric
//                 weight per piece (length × width × height in cm ÷ the divisor), summed and rounded up to the service's
//                 step; price from the zone's slab, then fuel on freight and COD; the promised days for the zone, and the
//                 service's on-time record from our own delivered parcels with its range (metrics.ts `parcelOnTime`).
//                 Cheapest first. The choice is a person's, with the reason recorded on `PARCEL_BOOKED`.
//   labels        a 100 × 150 mm (4 × 6 inch) label per piece with a QR code of our reference, and a field for the
//                 carrier's tracking number. A tracking number is typed or imported (`PARCEL_TRACKING_SET`), never made up
//                 (rule 7): nothing in this file writes one, and a label without one shows an empty field.
//   manifests     the day's parcels per carrier, for the hand-over.
//   audit         parcel invoices (`PARCEL_INVOICE_IMPORTED`, from the carrier's invoice sheet) checked line by line
//                 against the published sheet the parcel was booked on: zone, billed weight against our chargeable
//                 weight, slab price and surcharges. Each line billed above what the sheet gives becomes a recovery
//                 finding (findings.ts): a wrong zone as `parcel-zone`, a billed weight above ours as `reweigh`, a price
//                 above the slab as `overcharge`. A finding is not a case; a person opens one (recovery.ts).
//
// Booking with a carrier's system and fetching its real labels belong to the connector framework (#550, code session).
// Prices exclude GST. Pure: reads events, writes nothing.
import type { Field, RowError, SheetMapping } from "./sheets";
import { missingFields, sheetDate, sheetNum, toRecords } from "./sheets";
import type { FamilyId } from "./eventfamily";
import type { ProductMaster } from "./product";
import { hash } from "./ids";
import type { Finding } from "./findings";

const D = 864e5;
const IST = 330 * 60_000;
const r2 = (v: number) => Math.round(v * 100) / 100;
const up = (v: number, step: number) =>
  step > 0 ? Math.ceil(v / step - 1e-9) * step : v;
const inr = (v: number) =>
  `₹${r2(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const kgText = (v: number) => `${r2(v)} kg`;

// the recovery type `parcel-zone` is in recovery.ts's built-in list, so the ledger names it without loading this file

// ---------- services ----------
export interface ParcelZoneRow {
  zone: string;
  /** destination pincode or postcode prefix; '*' matches any */
  to: string;
  /** origin prefix the row applies to; absent applies from anywhere */
  from?: string;
}
export interface ParcelSlab {
  upToKg: number;
  price: number;
}
export interface ParcelZoneRate {
  zone: string;
  slabs: ParcelSlab[];
  /** beyond the last slab: each further step of `stepKg` costs `price`; absent means the service does not carry heavier */
  extra?: { stepKg: number; price: number };
  /** delivery promise in days from booking */
  days: number;
}
export interface ParcelService {
  /** fixed by carrier and service name */
  id: string;
  carrier: string;
  service: string;
  /** cm³ per kg for volumetric weight, e.g. 5000 */
  divisor: number;
  /** chargeable weight is rounded up to this step, kg */
  roundKg: number;
  fuelPct: number;
  codPct: number;
  codMin: number;
  zones: ParcelZoneRow[];
  rates: ParcelZoneRate[];
  version: number;
  validFrom?: number;
  /** where the sheet came from */
  source: string;
  /** a made-up sheet for practice (sandbox only) */
  sample?: boolean;
  publishedBy?: string;
  publishedAt?: number;
}
export const serviceId = (carrier: string, service: string) =>
  `PS${hash(`${carrier.trim().toLowerCase()}|${service.trim().toLowerCase()}`).slice(0, 8).toUpperCase()}`;
export const serviceName = (s: Pick<ParcelService, "carrier" | "service">) =>
  `${s.carrier} ${s.service}`;

// ---------- parcels ----------
export interface ParcelPiece {
  kg: number;
  /** outside size in cm, when known */
  l?: number;
  w?: number;
  h?: number;
  /** volume in cm³ */
  cm3: number;
  /** where the size came from */
  basis: "typed" | "product master" | "order line";
}
export interface ParcelRequest {
  fromPin: string;
  toPin: string;
  pieces: ParcelPiece[];
  /** cash to collect on delivery, INR */
  cod?: number;
  clientId?: string;
  orderId?: string;
  orderRef?: string;
}
export interface ParcelQuote {
  zone: string;
  actualKg: number;
  volumetricKg: number;
  chargeableKg: number;
  slab: string;
  freight: number;
  fuel: number;
  cod: number;
  total: number;
  days: number;
}
export interface Booked extends ParcelRequest {
  id: string;
  /** our reference, printed on the label; not the carrier's tracking number */
  ref: string;
  serviceId: string;
  serviceVersion: number;
  carrier: string;
  service: string;
  quote: ParcelQuote;
  /** why this service: the person's words */
  reason: string;
  /** the other services and their totals when the choice was made, for the record */
  compared: { serviceId: string; total: number | null; days: number | null }[];
  sample?: boolean;
}
export interface ParcelState extends Booked {
  bookedAt: number;
  bookedBy: string;
  /** promised delivery: the end of the day (India time) `days` days after booking */
  dueBy: number;
  tracking?: {
    number: string;
    via: "typed" | "import";
    at: number;
    by: string;
  };
  deliveredAt?: number;
  deliveredVia?: "typed" | "import";
  /** practice history for the sandbox's on-time records (`PARCEL_PRACTICE_SET`) */
  practice?: boolean;
}

// ---------- invoices ----------
export interface ParcelInvoiceLine {
  n: number;
  /** our reference or the carrier's tracking number, as the invoice gives it */
  ref?: string;
  tracking?: string;
  billedKg: number;
  zone?: string;
  freight: number;
  fuel: number;
  cod: number;
}
export interface ParcelInvoice {
  id: string;
  number: string;
  carrier: string;
  date: number;
  lines: ParcelInvoiceLine[];
  via: string;
  sample?: boolean;
}

export type ParcelEvent =
  | { type: "PARCEL_SERVICE_PUBLISHED"; service: ParcelService }
  | { type: "PARCEL_BOOKED"; parcel: Booked }
  | {
      type: "PARCEL_TRACKING_SET";
      parcelId: string;
      tracking: string;
      via: "typed" | "import";
    }
  | {
      type: "PARCEL_DELIVERED";
      parcelId: string;
      at: number;
      via: "typed" | "import";
      sample?: boolean;
    }
  | { type: "PARCEL_INVOICE_IMPORTED"; invoice: ParcelInvoice }
  /** practice history for the sandbox, one document: past sample parcels with their deliveries; ignored in the live workspace */
  | { type: "PARCEL_PRACTICE_SET"; parcels: PracticeParcel[]; sample: true };
export type PracticeParcel = Booked & { bookedAt: number; deliveredAt: number };

/** Security-pack family of each ParcelEvent (#487). Feature pull requests edit this map, not `docs/security/pack.md`. */
export const PARCEL_EVENT_FAMILY: Record<ParcelEvent["type"], FamilyId> = {
  PARCEL_SERVICE_PUBLISHED: "audit",
  PARCEL_BOOKED: "orders",
  PARCEL_TRACKING_SET: "shipments",
  PARCEL_DELIVERED: "shipments",
  PARCEL_INVOICE_IMPORTED: "audit",
  PARCEL_PRACTICE_SET: "orders",
};

// ---------- checks ----------
/** A pincode or postcode as typed: 3 to 10 letters and digits, spaces dropped, upper case. */
export const cleanPin = (s: string) => s.replace(/\s+/g, "").toUpperCase();
export function pinError(pin: string): string | null {
  const p = cleanPin(pin);
  if (!p) return "Give a pincode or postcode.";
  if (!/^[A-Z0-9]{3,10}$/.test(p))
    return `"${pin}" is not a pincode or postcode.`;
  return null;
}
/** A tracking number as a person types or imports it: 6 to 40 letters, digits and dashes. Never generated here. */
export function trackingError(t: string): string | null {
  const v = t.trim();
  if (!v) return "Type the tracking number the carrier gave.";
  if (!/^[A-Za-z0-9][A-Za-z0-9-]{5,39}$/.test(v))
    return "A tracking number is 6 to 40 letters, digits or dashes.";
  return null;
}
export function serviceErrors(s: ParcelService): string[] {
  const e: string[] = [];
  if (!s.carrier.trim() || !s.service.trim())
    e.push("carrier and service are needed");
  if (!(s.divisor >= 1000 && s.divisor <= 10000))
    e.push(
      `volumetric divisor ${s.divisor} is outside 1,000 to 10,000 cm³ per kg`,
    );
  if (!(s.roundKg > 0 && s.roundKg <= 5))
    e.push(`weight rounding ${s.roundKg} kg is outside 0 to 5 kg`);
  if (!(s.fuelPct >= 0 && s.fuelPct <= 100))
    e.push(`fuel ${s.fuelPct}% is outside 0 to 100%`);
  if (!(s.codPct >= 0 && s.codPct <= 20) || !(s.codMin >= 0))
    e.push("COD charge must be 0 to 20% with a minimum of 0 or more");
  if (!s.rates.length) e.push("no zone has a price");
  const zones = new Set(s.zones.map((z) => z.zone));
  for (const r of s.rates) {
    if (!zones.has(r.zone)) e.push(`zone ${r.zone} has prices but no pincodes`);
    if (!r.slabs.length) e.push(`zone ${r.zone} has no slab`);
    for (let i = 0; i < r.slabs.length; i++) {
      const sl = r.slabs[i];
      if (!(sl.upToKg > 0) || !(sl.price >= 0))
        e.push(
          `zone ${r.zone}: a slab needs a weight above 0 and a price of 0 or more`,
        );
      if (i && !(sl.upToKg > r.slabs[i - 1].upToKg))
        e.push(`zone ${r.zone}: slab weights repeat`);
      if (i && sl.price < r.slabs[i - 1].price)
        e.push(`zone ${r.zone}: a heavier slab costs less than a lighter one`);
    }
    if (r.extra && !(r.extra.stepKg > 0 && r.extra.price >= 0))
      e.push(
        `zone ${r.zone}: the extra step needs a weight above 0 and a price`,
      );
    if (!(r.days >= 0 && r.days <= 60))
      e.push(`zone ${r.zone}: promised days must be 0 to 60`);
  }
  for (const z of zones)
    if (!s.rates.some((r) => r.zone === z))
      e.push(`zone ${z} has pincodes but no prices`);
  return [...new Set(e)];
}

// ---------- weights and prices ----------
/** Volumetric weight of a volume in cm³ at a divisor in cm³ per kg. */
export const volumetricKg = (cm3: number, divisor: number) =>
  divisor > 0 ? cm3 / divisor : 0;
/** Chargeable weight: per piece the larger of actual and volumetric weight, summed, then rounded up to the step. */
export function chargeable(
  pieces: ParcelPiece[],
  s: Pick<ParcelService, "divisor" | "roundKg">,
): { actualKg: number; volumetricKg: number; chargeableKg: number } {
  let a = 0,
    v = 0,
    c = 0;
  for (const p of pieces) {
    const vk = volumetricKg(p.cm3, s.divisor);
    a += p.kg;
    v += vk;
    c += Math.max(p.kg, vk);
  }
  return {
    actualKg: r2(a),
    volumetricKg: r2(v),
    chargeableKg: r2(up(r2(c), s.roundKg)),
  };
}
/** The zone a route falls in: rows whose destination prefix the pincode starts with ('*' any) and whose origin prefix,
 *  if any, the origin starts with; the longest destination prefix wins, then the longest origin prefix. */
export function zoneOf(
  s: Pick<ParcelService, "zones">,
  fromPin: string,
  toPin: string,
): string | null {
  const f = cleanPin(fromPin),
    t = cleanPin(toPin);
  let best: { z: string; tl: number; fl: number } | null = null;
  for (const r of s.zones) {
    const to = r.to === "*" ? "" : cleanPin(r.to);
    const from = r.from && r.from !== "*" ? cleanPin(r.from) : "";
    if (!t.startsWith(to) || !f.startsWith(from)) continue;
    if (
      !best ||
      to.length > best.tl ||
      (to.length === best.tl && from.length > best.fl)
    )
      best = { z: r.zone, tl: to.length, fl: from.length };
  }
  return best?.z ?? null;
}
/** The price of a weight in a zone: the first slab that holds it, else the last slab plus extra steps. */
export function slabPrice(
  r: ParcelZoneRate,
  kg: number,
): { price: number; slab: string } | null {
  const slabs = [...r.slabs].sort((a, b) => a.upToKg - b.upToKg);
  const at = slabs.find((x) => kg <= x.upToKg + 1e-9);
  if (at) return { price: at.price, slab: `up to ${at.upToKg} kg` };
  const last = slabs[slabs.length - 1];
  if (!last || !r.extra) return null;
  const steps = Math.ceil((kg - last.upToKg) / r.extra.stepKg - 1e-9);
  return {
    price: r2(last.price + steps * r.extra.price),
    slab: `${last.upToKg} kg + ${steps} × ${r.extra.stepKg} kg`,
  };
}
/** Fuel on freight, and COD as a share of the cash collected with a minimum. */
export function surcharges(
  s: Pick<ParcelService, "fuelPct" | "codPct" | "codMin">,
  freight: number,
  codAmount?: number,
): { fuel: number; cod: number } {
  return {
    fuel: r2((freight * s.fuelPct) / 100),
    cod:
      codAmount && codAmount > 0
        ? r2(Math.max(s.codMin, (codAmount * s.codPct) / 100))
        : 0,
  };
}
export type Priced =
  { ok: true; quote: ParcelQuote } | { ok: false; why: string };
/** One service's price for a parcel, or why it cannot carry it. */
export function priceParcel(
  s: ParcelService,
  req: Pick<ParcelRequest, "fromPin" | "toPin" | "pieces" | "cod">,
): Priced {
  if (!req.pieces.length) return { ok: false, why: "no pieces" };
  const zone = zoneOf(s, req.fromPin, req.toPin);
  if (!zone)
    return {
      ok: false,
      why: `does not serve ${cleanPin(req.fromPin)} to ${cleanPin(req.toPin)}`,
    };
  const rate = s.rates.find((r) => r.zone === zone);
  if (!rate) return { ok: false, why: `zone ${zone} has no prices` };
  const w = chargeable(req.pieces, s);
  const p = slabPrice(rate, w.chargeableKg);
  if (!p)
    return {
      ok: false,
      why: `${kgText(w.chargeableKg)} is above its heaviest slab in zone ${zone}`,
    };
  const sc = surcharges(s, p.price, req.cod);
  return {
    ok: true,
    quote: {
      zone,
      ...w,
      slab: p.slab,
      freight: p.price,
      ...sc,
      total: r2(p.price + sc.fuel + sc.cod),
      days: rate.days,
    },
  };
}

// ---------- rate shopping ----------
export interface OnTimeRecord {
  k: number;
  n: number;
  value: number | null;
  lo: number;
  hi: number;
}
export interface ShopRow {
  service: ParcelService;
  priced: Priced;
  onTime: OnTimeRecord | null;
}
/**
 * Every published service priced for one parcel: the ones that can carry it cheapest first (then fewer promised days,
 * then the better on-time record, then name), the ones that cannot at the end with why. The order is a suggestion;
 * a person chooses.
 */
export function rateShop(
  req: ParcelRequest,
  services: Iterable<ParcelService>,
  onTime: (serviceId: string) => OnTimeRecord | null = () => null,
): ShopRow[] {
  const rows = [...services].map((s) => ({
    service: s,
    priced: priceParcel(s, req),
    onTime: onTime(s.id),
  }));
  const ot = (r: ShopRow) => r.onTime?.value ?? -1;
  return rows.sort((a, b) => {
    if (a.priced.ok !== b.priced.ok) return a.priced.ok ? -1 : 1;
    if (a.priced.ok && b.priced.ok) {
      const d =
        a.priced.quote.total - b.priced.quote.total ||
        a.priced.quote.days - b.priced.quote.days ||
        ot(b) - ot(a);
      if (d) return d;
    }
    return serviceName(a.service).localeCompare(serviceName(b.service));
  });
}
/** The end of the day (India time) `days` days after `at`: when a parcel is due. */
export function dueBy(at: number, days: number): number {
  const local = at + IST + days * D;
  return Math.floor(local / D) * D + D - 1 - IST;
}
/** Pieces of an order: an item with its own package size and weight in the product master gives one piece per package;
 *  otherwise each line is one piece of its own weight and volume. */
export function piecesForOrder(
  lines: { sku: string; qty: number; weightKg: number; volumeCbm: number }[],
  master?: ProductMaster,
): ParcelPiece[] {
  const out: ParcelPiece[] = [];
  for (const l of lines) {
    const p = master?.items.get(l.sku);
    if (p && p.l != null && p.w != null && p.h != null && p.grossKg != null) {
      const n = Math.max(1, Math.ceil(l.qty / Math.max(1, p.unitsPer ?? 1)));
      for (let i = 0; i < Math.min(n, 50); i++)
        out.push({
          kg: p.grossKg,
          l: r2(p.l * 100),
          w: r2(p.w * 100),
          h: r2(p.h * 100),
          cm3: Math.round(p.l * p.w * p.h * 1e6),
          basis: "product master",
        });
    } else
      out.push({
        kg: r2(l.weightKg),
        cm3: Math.round(l.volumeCbm * 1e6),
        basis: "order line",
      });
  }
  return out;
}
export const PARCEL_MAX_PIECES = 50;
/** Checks a booking before it is written: reason given, pincodes and pieces sound, and the service can carry it.
 *  The booking carries no tracking number: the carrier gives one and a person enters it. */
export function planBooking(
  req: ParcelRequest,
  s: ParcelService,
  reason: string,
  compared: ShopRow[],
  opts: { key: string; sample: boolean },
): { ok: true; parcel: Booked } | { ok: false; why: string } {
  const pe = pinError(req.fromPin) ?? pinError(req.toPin);
  if (pe) return { ok: false, why: pe };
  if (!req.pieces.length || req.pieces.length > PARCEL_MAX_PIECES)
    return { ok: false, why: `A parcel has 1 to ${PARCEL_MAX_PIECES} pieces.` };
  if (req.pieces.some((p) => !(p.kg > 0 && p.kg <= 500) || !(p.cm3 >= 0)))
    return {
      ok: false,
      why: "Each piece needs a weight above 0 and up to 500 kg.",
    };
  if (!reason.trim())
    return {
      ok: false,
      why: "Say why this service: it is recorded with the booking.",
    };
  const p = priceParcel(s, req);
  if (!p.ok) return { ok: false, why: `${serviceName(s)} ${p.why}.` };
  const id = `PCL${hash(`parcel:${opts.key}`).slice(0, 9).toUpperCase()}`;
  return {
    ok: true,
    parcel: {
      ...req,
      fromPin: cleanPin(req.fromPin),
      toPin: cleanPin(req.toPin),
      id,
      ref: `P-${id.slice(3, 11)}`,
      serviceId: s.id,
      serviceVersion: s.version,
      carrier: s.carrier,
      service: s.service,
      quote: p.quote,
      reason: reason.trim().slice(0, 300),
      compared: compared.map((r) => ({
        serviceId: r.service.id,
        total: r.priced.ok ? r.priced.quote.total : null,
        days: r.priced.ok ? r.priced.quote.days : null,
      })),
      ...(opts.sample ? { sample: true } : {}),
    },
  };
}

// ---------- the book ----------
export interface ParcelBook {
  services: Map<string, ParcelService>;
  /** every version of every service, by id then version */
  versions: Map<string, Map<number, ParcelService>>;
  parcels: Map<string, ParcelState>;
  invoices: ParcelInvoice[];
}
type Ev = {
  type: string;
  recordedAt?: number;
  occurredAt?: number;
  actor?: string;
  [k: string]: unknown;
};
/** The parcel book from the log. In the live workspace (`live`) sample services, parcels and invoices are ignored. */
export function projectParcels(
  events: Iterable<Ev>,
  opts: { live: boolean },
): ParcelBook {
  const versions = new Map<string, Map<number, ParcelService>>();
  const parcels = new Map<string, ParcelState>();
  const invoices = new Map<string, ParcelInvoice>();
  const later: Ev[] = [];
  for (const e of events) {
    if (e.type === "PARCEL_SERVICE_PUBLISHED") {
      const s = e.service as ParcelService;
      if (!s?.id || (opts.live && s.sample)) continue;
      const m = versions.get(s.id) ?? new Map<number, ParcelService>();
      m.set(s.version, {
        ...s,
        publishedBy: e.actor,
        publishedAt: e.recordedAt,
      });
      versions.set(s.id, m);
    } else if (e.type === "PARCEL_BOOKED") {
      const p = e.parcel as Booked;
      if (!p?.id || (opts.live && p.sample) || parcels.has(p.id)) continue;
      const at = e.occurredAt ?? e.recordedAt ?? 0;
      parcels.set(p.id, {
        ...p,
        bookedAt: at,
        bookedBy: e.actor ?? "",
        dueBy: dueBy(at, p.quote.days),
      });
    } else if (e.type === "PARCEL_INVOICE_IMPORTED") {
      const inv = e.invoice as ParcelInvoice;
      if (!inv?.id || (opts.live && inv.sample)) continue;
      invoices.set(inv.id, inv);
    } else if (e.type === "PARCEL_PRACTICE_SET") {
      if (opts.live) continue;
      for (const p of (e.parcels as PracticeParcel[]) ?? []) {
        if (!p?.id || parcels.has(p.id)) continue;
        const { bookedAt, deliveredAt, ...b } = p;
        parcels.set(p.id, {
          ...b,
          sample: true,
          practice: true,
          bookedAt,
          bookedBy: e.actor ?? "",
          dueBy: dueBy(bookedAt, p.quote.days),
          deliveredAt,
          deliveredVia: "typed",
        });
      }
    } else if (
      e.type === "PARCEL_TRACKING_SET" ||
      e.type === "PARCEL_DELIVERED"
    )
      later.push(e);
  }
  for (const e of later) {
    const p = parcels.get(String(e.parcelId));
    if (!p) continue;
    if (e.type === "PARCEL_TRACKING_SET")
      p.tracking = {
        number: String(e.tracking),
        via: e.via === "import" ? "import" : "typed",
        at: e.recordedAt ?? 0,
        by: e.actor ?? "",
      };
    else if (typeof e.at === "number") {
      p.deliveredAt = e.at;
      p.deliveredVia = e.via === "import" ? "import" : "typed";
    }
  }
  const services = new Map<string, ParcelService>();
  for (const [id, m] of versions)
    services.set(id, m.get(Math.max(...m.keys()))!);
  return {
    services,
    versions,
    parcels,
    invoices: [...invoices.values()].sort(
      (a, b) => b.date - a.date || a.number.localeCompare(b.number),
    ),
  };
}
/** Delivered parcels of a service with their due and delivered times, for its on-time record (metrics.ts `parcelOnTime`). */
export function deliveredOf(
  book: ParcelBook,
  serviceId: string,
): { dueBy: number; deliveredAt: number }[] {
  return [...book.parcels.values()]
    .filter((p) => p.serviceId === serviceId && p.deliveredAt != null)
    .map((p) => ({ dueBy: p.dueBy, deliveredAt: p.deliveredAt! }));
}

// ---------- labels and manifests ----------
export interface ParcelLabel {
  code: string;
  n: number;
  of: number;
  ref: string;
  carrier: string;
  service: string;
  /** the carrier's tracking number as entered; null until a person enters it */
  tracking: string | null;
  fromPin: string;
  toPin: string;
  kg: number;
  cod: number;
  orderRef?: string;
  sample: boolean;
}
export const parcelCode = (ref: string, n: number, of: number) =>
  `4PLP/${ref}/${n}/${of}`;
export function parcelLabels(p: ParcelState): ParcelLabel[] {
  return p.pieces.map((x, i) => ({
    code: parcelCode(p.ref, i + 1, p.pieces.length),
    n: i + 1,
    of: p.pieces.length,
    ref: p.ref,
    carrier: p.carrier,
    service: p.service,
    tracking: p.tracking?.number ?? null,
    fromPin: p.fromPin,
    toPin: p.toPin,
    kg: r2(x.kg),
    cod: p.cod ?? 0,
    ...(p.orderRef ? { orderRef: p.orderRef } : {}),
    sample: !!p.sample,
  }));
}
/** The India-time day of a time, as YYYY-MM-DD. */
export const istDay = (t: number) =>
  new Date(t + IST).toISOString().slice(0, 10);
export interface Manifest {
  carrier: string;
  day: string;
  parcels: ParcelState[];
  pieces: number;
  kg: number;
  cod: number;
  /** parcels with no tracking number entered yet */
  noTracking: number;
}
/** The parcels booked on a day, one manifest per carrier. */
export function manifests(book: ParcelBook, day: string): Manifest[] {
  const by = new Map<string, ParcelState[]>();
  for (const p of book.parcels.values())
    if (istDay(p.bookedAt) === day)
      by.set(p.carrier, [...(by.get(p.carrier) ?? []), p]);
  return [...by.entries()]
    .map(([carrier, ps]) => ({
      carrier,
      day,
      parcels: ps.sort(
        (a, b) => a.bookedAt - b.bookedAt || a.ref.localeCompare(b.ref),
      ),
      pieces: ps.reduce((a, p) => a + p.pieces.length, 0),
      kg: r2(ps.reduce((a, p) => a + p.quote.chargeableKg, 0)),
      cod: r2(ps.reduce((a, p) => a + (p.cod ?? 0), 0)),
      noTracking: ps.filter((p) => !p.tracking).length,
    }))
    .sort((a, b) => a.carrier.localeCompare(b.carrier));
}

// ---------- the rate sheet ----------
export const PARCEL_RATE_FIELDS: Field[] = [
  {
    key: "carrier",
    label: "Carrier",
    required: true,
    aliases: ["carrier", "courier", "courier name", "carrier name", "partner"],
  },
  {
    key: "service",
    label: "Service",
    required: true,
    aliases: ["service", "product", "service name", "service type", "mode"],
  },
  {
    key: "zone",
    label: "Zone",
    required: true,
    aliases: ["zone", "zone name", "zone code", "region"],
  },
  {
    key: "upTo",
    label: "Up to kg",
    required: true,
    aliases: [
      "up to kg",
      "upto kg",
      "slab",
      "slab kg",
      "weight slab",
      "max kg",
      "weight up to",
    ],
  },
  {
    key: "price",
    label: "Price",
    required: true,
    aliases: ["price", "rate", "freight", "charge", "amount", "rate inr"],
  },
  {
    key: "to",
    label: "To pincodes",
    aliases: [
      "to pincodes",
      "pincodes",
      "destination pincodes",
      "to postcodes",
      "postcodes",
      "pincode prefixes",
      "destination prefixes",
    ],
    hint: "prefixes the zone covers, separated by commas or spaces; * for any. Needed on at least one row of each zone",
  },
  {
    key: "from",
    label: "From pincodes",
    aliases: [
      "from pincodes",
      "origin pincodes",
      "from postcodes",
      "origin prefixes",
    ],
    hint: "origin prefixes the zone applies to; anywhere when left out",
  },
  {
    key: "days",
    label: "Days",
    aliases: [
      "days",
      "tat",
      "transit days",
      "promise days",
      "delivery days",
      "sla days",
    ],
    hint: "promised days for the zone; needed on at least one row of each zone",
  },
  {
    key: "extraKg",
    label: "Extra step kg",
    aliases: [
      "extra step kg",
      "additional kg",
      "addl kg",
      "each additional kg",
    ],
    hint: "beyond the last slab, the step charged",
  },
  {
    key: "extraPrice",
    label: "Extra step price",
    aliases: [
      "extra step price",
      "additional price",
      "addl price",
      "additional rate",
    ],
  },
  {
    key: "divisor",
    label: "Volumetric divisor",
    aliases: [
      "volumetric divisor",
      "divisor",
      "volumetric factor",
      "cft divisor",
      "dim factor",
    ],
    hint: "cm³ per kg; 5000 when left out",
  },
  {
    key: "round",
    label: "Rounded to kg",
    aliases: ["rounded to kg", "rounding", "weight rounding", "round to kg"],
    hint: "0.5 when left out",
  },
  {
    key: "fuel",
    label: "Fuel %",
    aliases: ["fuel %", "fuel", "fuel surcharge", "fsc", "fsc %"],
  },
  {
    key: "codPct",
    label: "COD %",
    aliases: ["cod %", "cod", "cod charge %", "cod percent"],
  },
  {
    key: "codMin",
    label: "COD minimum",
    aliases: ["cod minimum", "cod min", "minimum cod", "cod minimum charge"],
  },
  {
    key: "validFrom",
    label: "Valid from",
    aliases: ["valid from", "effective", "effective from", "wef"],
  },
];
const get = (rec: Record<string, string>, m: SheetMapping, key: string) =>
  m[key] ? (rec[m[key]] ?? "") : "";
const prefixes = (s: string) =>
  s
    .split(/[,;\s]+/)
    .map((x) => (x.trim() === "*" ? "*" : cleanPin(x)))
    .filter(Boolean);
export const PARCEL_SHEET_MAX_ROWS = 3000;
/**
 * A flat rate sheet (one row per carrier, service, zone and slab) to services, each the next version of the one on
 * record. Service-wide settings (divisor, rounding, fuel, COD) take the first value given; a different one later is an
 * error on that row. A service with any error is not read.
 */
export function readParcelSheet(
  rows: string[][],
  m: SheetMapping,
  existing: ReadonlyMap<string, ParcelService>,
  opts: { source: string; sample: boolean },
): { services: ParcelService[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = missingFields(m, PARCEL_RATE_FIELDS);
  if (miss.length)
    return {
      services: [],
      errors: [{ row: 1, msg: `Missing columns: ${miss.join(", ")}` }],
      rows: records.length,
    };
  if (records.length > PARCEL_SHEET_MAX_ROWS)
    return {
      services: [],
      errors: [
        {
          row: 1,
          msg: `${records.length} rows; at most ${PARCEL_SHEET_MAX_ROWS} at a time`,
        },
      ],
      rows: records.length,
    };
  type Acc = {
    s: ParcelService;
    set: Record<string, number>;
    zoneDays: Map<string, number>;
    extra: Map<string, { stepKg: number; price: number }>;
    bad: boolean;
    firstRow: number;
  };
  const by = new Map<string, Acc>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k).trim();
    const carrier = g("carrier"),
      service = g("service"),
      zone = g("zone").toUpperCase();
    if (!carrier || !service || !zone) {
      errors.push({ row, msg: "carrier, service and zone are needed" });
      continue;
    }
    const id = serviceId(carrier, service);
    let a = by.get(id);
    if (!a) {
      const vf = g("validFrom") ? sheetDate(g("validFrom")) : undefined;
      a = {
        s: {
          id,
          carrier,
          service,
          divisor: 5000,
          roundKg: 0.5,
          fuelPct: 0,
          codPct: 0,
          codMin: 0,
          zones: [],
          rates: [],
          version: (existing.get(id)?.version ?? 0) + 1,
          source: opts.source.slice(0, 120),
          ...(vf ? { validFrom: vf } : {}),
          ...(opts.sample ? { sample: true } : {}),
        },
        set: {},
        zoneDays: new Map(),
        extra: new Map(),
        bad: false,
        firstRow: row,
      };
      by.set(id, a);
    }
    const fail = (msg: string) => {
      errors.push({ row, msg });
      a!.bad = true;
    };
    const upTo = sheetNum(g("upTo")),
      price = sheetNum(g("price"));
    if (!(upTo > 0)) fail(`up to kg "${g("upTo")}" is not a weight above 0`);
    if (!(price >= 0)) fail(`price "${g("price")}" is not a number`);
    for (const [key, field, lo, hi] of [
      ["divisor", "divisor", 1000, 10000],
      ["round", "roundKg", 0.01, 5],
      ["fuel", "fuelPct", 0, 100],
      ["codPct", "codPct", 0, 20],
      ["codMin", "codMin", 0, 1e6],
    ] as const) {
      if (!g(key)) continue;
      const v = sheetNum(g(key));
      if (!(v >= lo && v <= hi))
        fail(
          `${key === "round" ? "rounding" : key} "${g(key)}" is outside ${lo} to ${hi}`,
        );
      else if (a.set[field] != null && a.set[field] !== v)
        fail(
          `${key === "round" ? "rounding" : key} ${v} differs from ${a.set[field]} on an earlier row of ${carrier} ${service}`,
        );
      else {
        a.set[field] = v;
        (a.s as unknown as Record<string, number>)[field] = v;
      }
    }
    if (g("days")) {
      const d = sheetNum(g("days"));
      if (!(d >= 0 && d <= 60 && Number.isInteger(d)))
        fail(`days "${g("days")}" is not a whole number of days from 0 to 60`);
      else if (a.zoneDays.has(zone) && a.zoneDays.get(zone) !== d)
        fail(
          `days ${d} differs from ${a.zoneDays.get(zone)} on an earlier row of zone ${zone}`,
        );
      else a.zoneDays.set(zone, d);
    }
    if (g("extraKg") || g("extraPrice")) {
      const sk = sheetNum(g("extraKg")),
        sp = sheetNum(g("extraPrice"));
      if (!(sk > 0 && sp >= 0))
        fail("the extra step needs both a weight above 0 and a price");
      else a.extra.set(zone, { stepKg: sk, price: sp });
    }
    const tos = prefixes(g("to")),
      froms = prefixes(g("from"));
    if (tos.some((p) => p !== "*" && !/^[A-Z0-9]{1,10}$/.test(p)))
      fail(`pincodes "${g("to")}" are not prefixes`);
    for (const t of tos)
      for (const f of froms.length ? froms : [undefined])
        if (
          !a.s.zones.some((z) => z.zone === zone && z.to === t && z.from === f)
        )
          a.s.zones.push({ zone, to: t, ...(f ? { from: f } : {}) });
    if (upTo > 0 && price >= 0) {
      let zr = a.s.rates.find((x) => x.zone === zone);
      if (!zr) a.s.rates.push((zr = { zone, slabs: [], days: 0 }));
      if (zr.slabs.some((x) => x.upToKg === upTo))
        fail(`zone ${zone} has the ${upTo} kg slab twice`);
      else zr.slabs.push({ upToKg: upTo, price });
    }
  }
  const services: ParcelService[] = [];
  for (const a of by.values()) {
    for (const zr of a.s.rates) {
      zr.slabs.sort((x, y) => x.upToKg - y.upToKg);
      const d = a.zoneDays.get(zr.zone);
      if (d == null) {
        errors.push({
          row: a.firstRow,
          msg: `${a.s.carrier} ${a.s.service}: zone ${zr.zone} has no promised days`,
        });
        a.bad = true;
      } else zr.days = d;
      const ex = a.extra.get(zr.zone);
      if (ex) zr.extra = ex;
    }
    if (a.bad) continue;
    const se = serviceErrors(a.s);
    if (se.length)
      errors.push(
        ...se.map((msg) => ({
          row: a.firstRow,
          msg: `${a.s.carrier} ${a.s.service}: ${msg}`,
        })),
      );
    else services.push(a.s);
  }
  return {
    services,
    errors: errors.sort((x, y) => x.row - y.row),
    rows: records.length,
  };
}
export const PARCEL_SHEET_HEADER = PARCEL_RATE_FIELDS.map((f) => f.label);

// ---------- the invoice sheet ----------
export const PARCEL_INVOICE_FIELDS: Field[] = [
  {
    key: "number",
    label: "Invoice number",
    required: true,
    aliases: [
      "invoice number",
      "invoice",
      "invoice no",
      "bill number",
      "bill no",
    ],
  },
  {
    key: "carrier",
    label: "Carrier",
    required: true,
    aliases: ["carrier", "courier", "courier name", "carrier name"],
  },
  {
    key: "date",
    label: "Invoice date",
    aliases: ["invoice date", "date", "bill date"],
  },
  {
    key: "ref",
    label: "Our reference",
    aliases: [
      "our reference",
      "reference",
      "customer reference",
      "shipper reference",
      "ref",
    ],
  },
  {
    key: "tracking",
    label: "Tracking number",
    aliases: [
      "tracking number",
      "tracking",
      "awb",
      "awb number",
      "consignment number",
      "docket",
    ],
  },
  {
    key: "kg",
    label: "Billed weight kg",
    required: true,
    aliases: [
      "billed weight kg",
      "billed weight",
      "charged weight",
      "chargeable weight",
      "weight kg",
      "weight",
    ],
  },
  {
    key: "zone",
    label: "Billed zone",
    aliases: ["billed zone", "zone", "charged zone"],
  },
  {
    key: "freight",
    label: "Freight",
    required: true,
    aliases: [
      "freight",
      "freight charge",
      "base",
      "base charge",
      "basic freight",
    ],
  },
  { key: "fuel", label: "Fuel", aliases: ["fuel", "fuel surcharge", "fsc"] },
  {
    key: "cod",
    label: "COD charge",
    aliases: ["cod charge", "cod", "cod fee"],
  },
];
export const PARCEL_INVOICE_MAX_LINES = 1500;
/** An invoice sheet to invoices (rows with the same carrier and invoice number make one). A row needs our reference or
 *  the tracking number to be matched. */
export function readParcelInvoices(
  rows: string[][],
  m: SheetMapping,
  opts: { via: string; sample: boolean; now: number },
): { invoices: ParcelInvoice[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = missingFields(m, PARCEL_INVOICE_FIELDS);
  if (miss.length)
    return {
      invoices: [],
      errors: [{ row: 1, msg: `Missing columns: ${miss.join(", ")}` }],
      rows: records.length,
    };
  if (records.length > PARCEL_INVOICE_MAX_LINES)
    return {
      invoices: [],
      errors: [
        {
          row: 1,
          msg: `${records.length} rows; at most ${PARCEL_INVOICE_MAX_LINES} at a time`,
        },
      ],
      rows: records.length,
    };
  const by = new Map<string, ParcelInvoice>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k).trim();
    const number = g("number"),
      carrier = g("carrier");
    if (!number || !carrier) {
      errors.push({ row, msg: "invoice number and carrier are needed" });
      continue;
    }
    const kg = sheetNum(g("kg")),
      freight = sheetNum(g("freight")),
      fuel = g("fuel") ? sheetNum(g("fuel")) : 0,
      cod = g("cod") ? sheetNum(g("cod")) : 0;
    const err: string[] = [];
    if (!(kg > 0)) err.push(`billed weight "${g("kg")}" is not a weight`);
    if (!(freight >= 0)) err.push(`freight "${g("freight")}" is not a number`);
    if (!(fuel >= 0) || !(cod >= 0))
      err.push("fuel and COD charge must be numbers");
    if (!g("ref") && !g("tracking"))
      err.push("give our reference or the tracking number");
    const date = g("date") ? sheetDate(g("date")) : opts.now;
    if (date == null) err.push(`unreadable date "${g("date")}"`);
    if (err.length) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const id = `PI${hash(`${carrier.toLowerCase()}|${number}`).slice(0, 9).toUpperCase()}`;
    let inv = by.get(id);
    if (!inv)
      by.set(
        id,
        (inv = {
          id,
          number,
          carrier,
          date: date!,
          lines: [],
          via: opts.via.slice(0, 120),
          ...(opts.sample ? { sample: true } : {}),
        }),
      );
    inv.lines.push({
      n: inv.lines.length + 1,
      ...(g("ref") ? { ref: g("ref") } : {}),
      ...(g("tracking") ? { tracking: g("tracking") } : {}),
      billedKg: kg,
      ...(g("zone") ? { zone: g("zone").toUpperCase() } : {}),
      freight: r2(freight),
      fuel: r2(fuel),
      cod: r2(cod),
    });
  }
  return { invoices: [...by.values()], errors, rows: records.length };
}

// ---------- the audit ----------
export type AuditFlag =
  "ok" | "zone" | "weight" | "rate" | "unmatched" | "no-sheet";
export const AUDIT_FLAG_LABEL: Record<AuditFlag, string> = {
  ok: "As the sheet",
  zone: "Billed in another zone",
  weight: "Billed weight above ours",
  rate: "Price above the sheet",
  unmatched: "No parcel of ours",
  "no-sheet": "Sheet version not on record",
};
export interface AuditLine {
  line: ParcelInvoiceLine;
  parcel?: ParcelState;
  flag: AuditFlag;
  billed: number;
  /** what the sheet gives for our zone and our chargeable weight */
  expected: number | null;
  over: number;
  evidence: string[];
}
export const PARCEL_TOL_INR = 1;
const findParcel = (book: ParcelBook, l: ParcelInvoiceLine) => {
  for (const p of book.parcels.values())
    if (
      (l.ref && p.ref === l.ref.trim()) ||
      (l.tracking && p.tracking?.number === l.tracking.trim())
    )
      return p;
  return undefined;
};
/** Each line of a parcel invoice against the sheet version its parcel was booked on. */
export function auditInvoice(
  inv: ParcelInvoice,
  book: ParcelBook,
): AuditLine[] {
  return inv.lines.map((l) => {
    const billed = r2(l.freight + l.fuel + l.cod);
    const p = findParcel(book, l);
    if (!p)
      return {
        line: l,
        flag: "unmatched",
        billed,
        expected: null,
        over: 0,
        evidence: [
          `No parcel of ours has reference ${l.ref ?? "–"} or tracking number ${l.tracking ?? "–"}.`,
        ],
      };
    const s = book.versions.get(p.serviceId)?.get(p.serviceVersion);
    if (!s)
      return {
        line: l,
        parcel: p,
        flag: "no-sheet",
        billed,
        expected: null,
        over: 0,
        evidence: [
          `${p.carrier} ${p.service} version ${p.serviceVersion} is not on record.`,
        ],
      };
    const zone = zoneOf(s, p.fromPin, p.toPin) ?? p.quote.zone;
    const w = chargeable(p.pieces, s);
    const rate = s.rates.find((r) => r.zone === zone);
    const sp = rate ? slabPrice(rate, w.chargeableKg) : null;
    const expFreight = sp?.price ?? p.quote.freight;
    const sc = surcharges(s, expFreight, p.cod);
    const expected = r2(expFreight + sc.fuel + sc.cod);
    const over = r2(billed - expected);
    const ev = [
      `Sheet: ${serviceName(s)} version ${s.version}${s.sample ? " (sample sheet)" : ""}, ${s.source}.`,
      `Ours: ${p.fromPin} to ${p.toPin} is zone ${zone}; ${p.pieces.length} piece${p.pieces.length === 1 ? "" : "s"}, actual ${kgText(w.actualKg)}, volumetric ${kgText(w.volumetricKg)} at ${s.divisor} cm³/kg, chargeable ${kgText(w.chargeableKg)}; ${sp?.slab ?? "no slab"} ${inr(expFreight)}, fuel ${inr(sc.fuel)}${sc.cod ? `, COD ${inr(sc.cod)}` : ""}: ${inr(expected)}.`,
      `Billed: zone ${l.zone ?? "not given"}, ${kgText(l.billedKg)}, freight ${inr(l.freight)}, fuel ${inr(l.fuel)}${l.cod ? `, COD ${inr(l.cod)}` : ""}: ${inr(billed)}.`,
    ];
    if (over <= PARCEL_TOL_INR)
      return {
        line: l,
        parcel: p,
        flag: "ok",
        billed,
        expected,
        over: Math.max(0, over),
        evidence: ev,
      };
    const zoneWrong = !!l.zone && l.zone !== zone;
    const kgWrong = l.billedKg > w.chargeableKg + 1e-9;
    if (zoneWrong) {
      const br = s.rates.find((r) => r.zone === l.zone);
      const bp = br ? slabPrice(br, w.chargeableKg) : null;
      if (bp)
        ev.push(
          `Zone ${l.zone} on the sheet at our weight is ${inr(bp.price)} freight.`,
        );
    }
    if (kgWrong && rate) {
      const bp = slabPrice(rate, l.billedKg);
      if (bp)
        ev.push(
          `At the billed ${kgText(l.billedKg)} the sheet gives ${inr(bp.price)} freight in zone ${zone}.`,
        );
    }
    return {
      line: l,
      parcel: p,
      flag: zoneWrong ? "zone" : kgWrong ? "weight" : "rate",
      billed,
      expected,
      over,
      evidence: ev,
    };
  });
}
export type ParcelAuditQueue =
  | "attention"
  | "above"
  | "unmatched"
  | "no-sheet"
  | "ok"
  | "all";
/** The invoice audit lines in one queue, by the same flag and over amount each line states. */
export function filterParcelAuditLines(
  lines: readonly AuditLine[],
  queue: ParcelAuditQueue,
): AuditLine[] {
  if (queue === "all") return [...lines];
  return lines.filter((l) =>
    queue === "attention"
      ? l.flag !== "ok"
      : queue === "above"
        ? l.over > PARCEL_TOL_INR
        : l.flag === queue,
  );
}
const FLAG_FINDING: Partial<
  Record<AuditFlag, { type: string; rule: string; title: string }>
> = {
  zone: {
    type: "parcel-zone",
    rule: "parcel-zone",
    title: "Parcel billed in the wrong zone",
  },
  weight: {
    type: "reweigh",
    rule: "parcel-weight",
    title: "Parcel billed above our chargeable weight",
  },
  rate: {
    type: "overcharge",
    rule: "parcel-slab",
    title: "Parcel price above the published slab",
  },
};
/** Recovery findings (#567) from the parcel invoice audit: one per line billed above the sheet. */
export function parcelFindings(book: ParcelBook, sandbox: boolean): Finding[] {
  const out: Finding[] = [];
  for (const inv of book.invoices)
    for (const a of auditInvoice(inv, book)) {
      const f = FLAG_FINDING[a.flag];
      if (!f || !a.parcel || !(a.over > PARCEL_TOL_INR)) continue;
      out.push({
        id: `F${hash(`parcel:${inv.id}:${a.line.n}`).slice(0, 10).toUpperCase()}`,
        type: f.type,
        rule: f.rule,
        title: `${f.title}: ${a.parcel.ref}${a.parcel.tracking ? ` (${a.parcel.tracking.number})` : ""}`,
        partyId: inv.carrier,
        ...(a.parcel.clientId ? { clientId: a.parcel.clientId } : {}),
        ref: a.parcel.ref,
        ccy: "INR",
        amount: a.over,
        amountInr: a.over,
        evidence: [
          `Invoice ${inv.number} line ${a.line.n}.`,
          ...a.evidence,
          `Asked back: ${inr(a.over)} (prices exclude GST).`,
        ],
        at: inv.date,
        lines: [{ invoiceId: inv.id, invoiceNumber: inv.number, n: a.line.n }],
        alsoAudit: false,
        simulated: sandbox || !!inv.sample,
      });
    }
  return out;
}

// ---------- sample data: the sandbox only ----------
/** Three made-up services from a Mumbai-area origin, as a rate sheet. Sandbox only: the screen offers it there alone,
 *  and a sheet read from it is published marked sample. */
export const SAMPLE_PARCEL_NOTE =
  "Sample rate sheet: made-up carriers and prices for practice, not real rates.";
export function sampleParcelRows(): string[][] {
  const H = PARCEL_SHEET_HEADER;
  const svc = [
    {
      carrier: "Sample Swift Couriers",
      service: "Express",
      mult: 1.35,
      days: { A: 1, B: 2, C: 2, D: 3, E: 5 },
      fuel: 18,
      divisor: 5000,
      extra: 55,
    },
    {
      carrier: "Sample Swift Couriers",
      service: "Surface",
      mult: 1,
      days: { A: 2, B: 3, C: 4, D: 6, E: 9 },
      fuel: 12,
      divisor: 4000,
      extra: 32,
    },
    {
      carrier: "Sample Blue Parcel",
      service: "Standard",
      mult: 1.1,
      days: { A: 1, B: 3, C: 3, D: 5, E: 8 },
      fuel: 15,
      divisor: 5000,
      extra: 40,
    },
  ];
  const zones: { z: "A" | "B" | "C" | "D" | "E"; to: string; base: number }[] =
    [
      { z: "A", to: "400 401", base: 45 },
      { z: "B", to: "41 42 43 44", base: 60 },
      { z: "C", to: "110 560 600 700 500", base: 75 },
      { z: "D", to: "*", base: 90 },
      { z: "E", to: "78 79 18 19 744", base: 120 },
    ];
  const out: string[][] = [[SAMPLE_PARCEL_NOTE], H];
  for (const s of svc)
    for (const z of zones) {
      // the blue parcel service does not serve the special zone
      if (s.carrier === "Sample Blue Parcel" && z.z === "E") continue;
      const slabs = [0.5, 1, 2, 5];
      slabs.forEach((kg, i) => {
        const price = Math.round(z.base * s.mult * (1 + i * 0.7));
        const row: Record<string, string> = {
          Carrier: s.carrier,
          Service: s.service,
          Zone: z.z,
          "Up to kg": String(kg),
          Price: String(price),
        };
        if (i === 0)
          Object.assign(row, {
            "To pincodes": z.to,
            "From pincodes": "4",
            Days: String(s.days[z.z]),
          });
        if (i === slabs.length - 1)
          Object.assign(row, {
            "Extra step kg": "1",
            "Extra step price": String(Math.round(s.extra * (z.base / 60))),
          });
        if (z.z === "A" && i === 0)
          Object.assign(row, {
            "Volumetric divisor": String(s.divisor),
            "Rounded to kg": "0.5",
            "Fuel %": String(s.fuel),
            "COD %": "2",
            "COD minimum": "40",
          });
        out.push(H.map((h) => row[h] ?? ""));
      });
    }
  return out;
}
/** A sample invoice for the sandbox's booked parcels of one carrier: the first billed in the next dearer zone, the second
 *  at a heavier weight, the rest as the sheet. Only parcels booked as sample; never in the live workspace. */
export function sampleInvoiceRows(
  book: ParcelBook,
  carrier: string,
  opts: { canSimulate: boolean; now: number },
): string[][] {
  if (!opts.canSimulate)
    throw new Error("Sample invoices are made in the sandbox only.");
  const ps = [...book.parcels.values()]
    .filter((p) => p.sample && !p.practice && p.carrier === carrier)
    .sort((a, b) => a.bookedAt - b.bookedAt);
  const H = PARCEL_INVOICE_FIELDS.map((f) => f.label);
  const out: string[][] = [
    ["Sample invoice: made up from practice parcels, not a real bill."],
    H,
  ];
  const date = new Date(opts.now + IST).toISOString().slice(0, 10);
  const number = `SAMPLE-${hash(`${carrier}:${ps.map((p) => p.id).join(",")}`)
    .slice(0, 6)
    .toUpperCase()}`;
  ps.forEach((p, i) => {
    const s = book.versions.get(p.serviceId)?.get(p.serviceVersion);
    let zone = p.quote.zone,
      kg = p.quote.chargeableKg,
      freight = p.quote.freight;
    if (s && i === 0) {
      const z = s.rates
        .map((r) => ({ r, pr: slabPrice(r, kg) }))
        .filter((x) => x.pr && x.pr.price > freight)
        .sort((a, b) => a.pr!.price - b.pr!.price)[0];
      if (z) {
        zone = z.r.zone;
        freight = z.pr!.price;
      }
    } else if (s && i === 1) {
      const r = s.rates.find((x) => x.zone === zone);
      const ws = r
        ? [
            ...r.slabs.map((x) => x.upToKg),
            ...(r.extra
              ? [r.slabs[r.slabs.length - 1].upToKg + r.extra.stepKg]
              : []),
          ]
        : [];
      const heavier = r
        ? ws.find((w) => w > kg && (slabPrice(r, w)?.price ?? 0) > freight)
        : undefined;
      if (r && heavier != null) {
        kg = heavier;
        freight = slabPrice(r, heavier)!.price;
      }
    }
    const sc = s
      ? surcharges(s, freight, p.cod)
      : { fuel: p.quote.fuel, cod: p.quote.cod };
    const row: Record<string, string> = {
      "Invoice number": number,
      Carrier: carrier,
      "Invoice date": date,
      "Our reference": p.ref,
      "Tracking number": p.tracking?.number ?? "",
      "Billed weight kg": String(kg),
      "Billed zone": zone,
      Freight: String(freight),
      Fuel: String(sc.fuel),
      "COD charge": String(sc.cod),
    };
    out.push(H.map((h) => row[h] ?? ""));
  });
  return out;
}
/** Practice history for the on-time records: past sample parcels on each sample service, delivered on time or late,
 *  as one `PARCEL_PRACTICE_SET` event. Refused outside the sandbox. No tracking numbers: none is made up, even for practice. */
export function practiceHistory(
  book: ParcelBook,
  opts: { canSimulate: boolean; now: number; per?: number },
): PracticeParcel[] {
  if (!opts.canSimulate)
    throw new Error("Practice parcels are made in the sandbox only.");
  const out: PracticeParcel[] = [];
  const pins = ["400070", "411001", "560034", "110017", "781001", "382010"];
  for (const s of book.services.values()) {
    if (!s.sample) continue;
    const late = (parseInt(hash(s.id).slice(0, 4), 36) % 4) / 10 + 0.05; // each sample service its own lateness
    for (let i = 0; i < (opts.per ?? 24); i++) {
      const key = `practice:${s.id}:${s.version}:${i}`;
      const h = parseInt(hash(key).slice(0, 6), 36);
      const req: ParcelRequest = {
        fromPin: "400001",
        toPin: pins[h % pins.length],
        pieces: [
          {
            kg: 0.4 + (h % 30) / 10,
            cm3: 1000 + (h % 9) * 2500,
            basis: "typed",
          },
        ],
      };
      const r = planBooking(req, s, "Practice history", [], {
        key,
        sample: true,
      });
      if (!r.ok) continue;
      const bookedAt = opts.now - (40 - (i % 35)) * D - (h % 20) * 36e5;
      const due = dueBy(bookedAt, r.parcel.quote.days);
      const lateBy =
        (h % 1000) / 1000 < late ? (1 + (h % 3)) * D : -((h % 18) + 2) * 36e5;
      out.push({
        ...r.parcel,
        bookedAt,
        deliveredAt: Math.max(
          bookedAt + 36e5,
          Math.min(due + lateBy, opts.now - 36e5),
        ),
      });
    }
  }
  return out;
}
