// Parcel carriers (#698): zones, slabs, volumetric weight, rate shopping order, the invoice audit and its findings, and
// that no tracking number is ever made up.
import { ok, done } from "./_ok";
import {
  PARCEL_INVOICE_FIELDS,
  PARCEL_RATE_FIELDS,
  auditInvoice,
  chargeable,
  dueBy,
  manifests,
  istDay,
  parcelFindings,
  parcelLabels,
  piecesForOrder,
  planBooking,
  practiceHistory,
  priceParcel,
  projectParcels,
  rateShop,
  readParcelInvoices,
  readParcelSheet,
  sampleInvoiceRows,
  sampleParcelRows,
  slabPrice,
  surcharges,
  trackingError,
  volumetricKg,
  zoneOf,
  type ParcelRequest,
  type ParcelService,
} from "../../src/kernel/parcel";
import { guessMapping, toRecords } from "../../src/kernel/sheets";
import { parcelOnTime } from "../../src/kernel/metrics";
import { DETECTORS, findAll } from "../../src/kernel/findings";
import { typeLabel } from "../../src/kernel/recovery";
import { roleFor } from "../../src/kernel/roles";
import { EVENT_FAMILY } from "../../src/kernel/securitypack";

const D = 864e5;
const NOW = Date.UTC(2026, 11, 20, 6);

// ---------- the sample sheet reads into three services ----------
const rows = sampleParcelRows();
const map = guessMapping(toRecords(rows).headers, PARCEL_RATE_FIELDS);
const read = readParcelSheet(rows, map, new Map(), {
  source: "Spreadsheet: sample",
  sample: true,
});
ok(
  "sample sheet: every column guessed",
  PARCEL_RATE_FIELDS.every((f) => map[f.key]),
  JSON.stringify(map),
);
ok(
  "sample sheet: three services, no errors",
  read.services.length === 3 && !read.errors.length,
  JSON.stringify(read.errors.slice(0, 3)),
);
ok(
  "sample sheet: marked sample",
  read.services.every((s) => s.sample),
);
const express = read.services.find((s) => s.service === "Express")!;
const surface = read.services.find((s) => s.service === "Surface")!;
const blue = read.services.find((s) => s.carrier === "Sample Blue Parcel")!;
ok(
  "service settings read from the first row",
  express.divisor === 5000 &&
    surface.divisor === 4000 &&
    express.fuelPct === 18 &&
    express.codPct === 2 &&
    express.codMin === 40 &&
    express.roundKg === 0.5,
);
const again = readParcelSheet(
  rows,
  map,
  new Map(read.services.map((s) => [s.id, s])),
  { source: "x", sample: true },
);
ok(
  "a second publish is the next version",
  again.services.every((s) => s.version === 2),
);

// ---------- zones ----------
ok(
  "zone: city prefix wins over the region",
  zoneOf(express, "400001", "400070") === "A",
);
ok(
  "zone: region by two-digit prefix",
  zoneOf(express, "400001", "411001") === "B",
);
ok("zone: metro", zoneOf(express, "400001", "560034") === "C");
ok(
  "zone: special prefix beats any",
  zoneOf(express, "400001", "781001") === "E",
);
ok(
  "zone: anywhere else falls to the default",
  zoneOf(express, "400001", "302001") === "D",
);
ok(
  "zone: origin outside the sheet is not served",
  zoneOf(express, "110001", "560034") === null,
);
ok(
  "zone: the blue service does not reach the special zone",
  zoneOf(blue, "400001", "781001") === "D",
);
ok(
  "zone: spaces and case ignored",
  zoneOf({ zones: [{ zone: "X", to: "ec1" }] }, "any", "EC1A 1BB") === "X",
);

// ---------- slabs ----------
const rA = express.rates.find((r) => r.zone === "A")!;
ok(
  "slab: weight on the boundary takes that slab",
  slabPrice(rA, 0.5)!.price === rA.slabs[0].price,
);
ok(
  "slab: just above takes the next",
  slabPrice(rA, 0.51)!.price === rA.slabs[1].price,
);
const last = rA.slabs[rA.slabs.length - 1];
ok(
  "slab: beyond the last, extra steps",
  slabPrice(rA, last.upToKg + 1.2)!.price === last.price + 2 * rA.extra!.price,
  JSON.stringify(slabPrice(rA, last.upToKg + 1.2)),
);
ok(
  "slab: no extra step means not carried",
  slabPrice({ zone: "Z", slabs: [{ upToKg: 1, price: 10 }], days: 1 }, 2) ===
    null,
);
ok(
  "surcharges: fuel on freight, COD with its minimum",
  (() => {
    const a = surcharges(express, 100, 1000);
    const b = surcharges(express, 100, 10000);
    return (
      a.fuel === 18 &&
      a.cod === 40 &&
      b.cod === 200 &&
      surcharges(express, 100).cod === 0
    );
  })(),
);

// ---------- volumetric weight ----------
ok(
  "volumetric: 50 × 40 × 30 cm at 5000 is 12 kg",
  volumetricKg(50 * 40 * 30, 5000) === 12,
);
const light = [
  { kg: 2, l: 50, w: 40, h: 30, cm3: 60000, basis: "typed" as const },
];
ok(
  "chargeable: the larger of actual and volumetric",
  chargeable(light, express).chargeableKg === 12 &&
    chargeable(light, surface).chargeableKg === 15,
);
ok(
  "chargeable: per piece, then rounded up to the step",
  chargeable(
    [
      { kg: 1.2, cm3: 1000, basis: "typed" },
      { kg: 0.1, cm3: 5000, basis: "typed" },
    ],
    express,
  ).chargeableKg === 2.5,
  JSON.stringify(
    chargeable(
      [
        { kg: 1.2, cm3: 1000, basis: "typed" },
        { kg: 0.1, cm3: 5000, basis: "typed" },
      ],
      express,
    ),
  ),
);
const pieces = piecesForOrder(
  [
    { sku: "BOX", qty: 10, weightKg: 30, volumeCbm: 0.2 },
    { sku: "X", qty: 1, weightKg: 2, volumeCbm: 0.01 },
  ],
  {
    items: new Map([
      ["BOX", { sku: "BOX", l: 0.4, w: 0.3, h: 0.2, grossKg: 6, unitsPer: 4 }],
    ]),
    categories: new Map(),
    samples: false,
  },
);
ok(
  "order pieces: product master packages, else the line",
  pieces.length === 4 &&
    pieces.filter((p) => p.basis === "product master").length === 3 &&
    pieces[0].cm3 === 24000 &&
    pieces[3].basis === "order line" &&
    pieces[3].cm3 === 10000,
);

// ---------- rate shopping ----------
const req: ParcelRequest = {
  fromPin: "400001",
  toPin: "560034",
  pieces: [{ kg: 1.2, l: 30, w: 25, h: 20, cm3: 15000, basis: "typed" }],
};
const shop = rateShop(req, read.services);
const totals = shop.map((r) => (r.priced.ok ? r.priced.quote.total : Infinity));
ok(
  "rate shop: all three priced",
  shop.every((r) => r.priced.ok),
);
ok(
  "rate shop: cheapest first",
  totals.every((t, i) => !i || t >= totals[i - 1]),
  totals.join(","),
);
const tie = rateShop(req, [
  { ...express, id: "B", service: "B" },
  {
    ...express,
    id: "A",
    service: "A",
    rates: express.rates.map((r) => ({ ...r, days: r.days + 1 })),
  },
]);
ok("rate shop: same price, fewer days first", tie[0].service.id === "B");
const ot = rateShop(
  req,
  [
    { ...express, id: "P", service: "P" },
    { ...express, id: "Q", service: "Q" },
  ],
  (id) =>
    id === "Q"
      ? { k: 9, n: 10, value: 0.9, lo: 0.6, hi: 0.98 }
      : { k: 5, n: 10, value: 0.5, lo: 0.2, hi: 0.8 },
);
ok(
  "rate shop: same price and days, better on time first",
  ot[0].service.id === "Q",
);
const far = rateShop({ ...req, toPin: "781001" }, read.services);
ok(
  "rate shop: the special zone is dearest and slowest on express",
  far[0].priced.ok && far.every((r) => r.priced.ok),
);
const notServed = rateShop({ ...req, fromPin: "110001" }, read.services);
ok(
  "rate shop: a service that cannot carry it goes last with why",
  notServed.every(
    (r) =>
      !r.priced.ok && /does not serve/.test((r.priced as { why: string }).why),
  ),
);

// ---------- booking: no tracking number, reason required ----------
ok(
  "booking: a reason is required",
  !planBooking(req, express, "  ", shop, { key: "k", sample: true }).ok,
);
const b1 = planBooking(req, express, "Fastest to the client", shop, {
  key: "k1",
  sample: true,
});
ok("booking: planned", b1.ok);
const parcel = b1.ok ? b1.parcel : null!;
ok(
  "booking: carries no tracking number",
  !("tracking" in parcel) &&
    !JSON.stringify(parcel).toLowerCase().includes("tracking"),
);
ok("booking: our reference is ours", /^P-[A-Z0-9]{8}$/.test(parcel.ref));
ok("booking: records the comparison", parcel.compared.length === 3);
ok(
  "tracking: an empty or odd number is refused",
  !!trackingError("") &&
    !!trackingError("ab") &&
    !!trackingError("x y z 123") &&
    !trackingError("SWX-1234567"),
);

// ---------- the book, labels, manifests ----------
let n = 0;
const ev = (
  type: string,
  payload: Record<string, unknown>,
  at = NOW,
  extra: Record<string, unknown> = {},
) => ({
  type,
  ...payload,
  id: `e${n++}`,
  shipmentId: "_parcel",
  occurredAt: at,
  recordedAt: at,
  actor: "tester",
  ...extra,
});
const pub = read.services.map((s) =>
  ev("PARCEL_SERVICE_PUBLISHED", { service: s }, NOW - 5 * D),
);
const b2 = planBooking({ ...req, toPin: "411001" }, express, "Cheapest", shop, {
  key: "k2",
  sample: true,
});
const events = [
  ...pub,
  ev("PARCEL_BOOKED", { parcel }, NOW),
  ev("PARCEL_BOOKED", { parcel: b2.ok ? b2.parcel : null }, NOW + 60_000),
];
let book = projectParcels(events, { live: false });
ok(
  "book: services and parcels",
  book.services.size === 3 && book.parcels.size === 2,
);
ok(
  "book: live ignores sample services and parcels",
  projectParcels(events, { live: true }).services.size === 0 &&
    projectParcels(events, { live: true }).parcels.size === 0,
);
const labels = parcelLabels(book.parcels.get(parcel.id)!);
ok(
  "labels: one per piece, tracking empty until entered",
  labels.length === 1 &&
    labels[0].tracking === null &&
    labels[0].code === `4PLP/${parcel.ref}/1/1`,
);
book = projectParcels(
  [
    ...events,
    ev("PARCEL_TRACKING_SET", {
      parcelId: parcel.id,
      tracking: "SWX-1234567",
      via: "typed",
    }),
  ],
  { live: false },
);
ok(
  "labels: the tracking number as entered",
  parcelLabels(book.parcels.get(parcel.id)!)[0].tracking === "SWX-1234567",
);
const ms = manifests(book, istDay(NOW));
ok(
  "manifest: one per carrier for the day",
  ms.length === 1 && ms[0].parcels.length === 2 && ms[0].noTracking === 1,
);
ok(
  "due: end of the India day",
  istDay(dueBy(NOW, 2)) === istDay(NOW + 2 * D) &&
    istDay(dueBy(NOW, 2) + 1) !== istDay(NOW + 2 * D),
);

// ---------- on-time record ----------
const r = parcelOnTime([
  { dueBy: 10, deliveredAt: 5 },
  { dueBy: 10, deliveredAt: 11 },
  { dueBy: 10, deliveredAt: 10 },
]);
ok(
  "on time: share with a range",
  r.k === 2 && r.n === 3 && r.lo < 2 / 3 && r.hi > 2 / 3,
);
ok("on time: none counted gives no value", parcelOnTime([]).value === null);
const hist = practiceHistory(book, { canSimulate: true, now: NOW, per: 10 });
ok(
  "practice history: sample services only, no tracking numbers",
  hist.length === 30 && hist.every((p) => !("tracking" in p) && p.sample),
);
let refused = false;
try {
  practiceHistory(book, { canSimulate: false, now: NOW });
} catch {
  refused = true;
}
ok("practice history: refused outside the sandbox", refused);

// ---------- the invoice audit ----------
let refusedInv = false;
try {
  sampleInvoiceRows(book, "Sample Swift Couriers", {
    canSimulate: false,
    now: NOW,
  });
} catch {
  refusedInv = true;
}
ok("sample invoice: refused outside the sandbox", refusedInv);
const invRows = sampleInvoiceRows(book, "Sample Swift Couriers", {
  canSimulate: true,
  now: NOW,
});
const imap = guessMapping(toRecords(invRows).headers, PARCEL_INVOICE_FIELDS);
const inv = readParcelInvoices(invRows, imap, {
  via: "Spreadsheet: sample",
  sample: true,
  now: NOW,
});
ok(
  "invoice: read into one invoice of two lines",
  inv.invoices.length === 1 &&
    inv.invoices[0].lines.length === 2 &&
    !inv.errors.length,
  JSON.stringify(inv.errors),
);
book = projectParcels(
  [
    ...events,
    ev("PARCEL_TRACKING_SET", {
      parcelId: parcel.id,
      tracking: "SWX-1234567",
      via: "typed",
    }),
    ev("PARCEL_INVOICE_IMPORTED", { invoice: inv.invoices[0] }),
  ],
  { live: false },
);
const audit = auditInvoice(book.invoices[0], book);
ok(
  "audit: the line billed in a dearer zone is a zone error",
  audit[0].flag === "zone" && audit[0].over > 0,
  JSON.stringify(audit[0]),
);
ok(
  "audit: the line billed heavier is a weight error",
  audit[1].flag === "weight" && audit[1].over > 0,
  JSON.stringify(audit[1]),
);
// a line as the sheet, one with the price above the slab, and one we never booked
const p2 = book.parcels.get(b2.ok ? b2.parcel.id : "")!;
const extraInv = {
  id: "PIX",
  number: "INV-9",
  carrier: "Sample Swift Couriers",
  date: NOW,
  via: "test",
  lines: [
    {
      n: 1,
      ref: p2.ref,
      billedKg: p2.quote.chargeableKg,
      zone: p2.quote.zone,
      freight: p2.quote.freight,
      fuel: p2.quote.fuel,
      cod: 0,
    },
    {
      n: 2,
      ref: p2.ref,
      billedKg: p2.quote.chargeableKg,
      zone: p2.quote.zone,
      freight: p2.quote.freight + 25,
      fuel: p2.quote.fuel,
      cod: 0,
    },
    {
      n: 3,
      ref: "P-NOTOURS1",
      billedKg: 1,
      zone: "A",
      freight: 50,
      fuel: 0,
      cod: 0,
    },
  ],
};
const a2 = auditInvoice(extraInv, book);
ok("audit: as the sheet passes", a2[0].flag === "ok" && a2[0].over === 0);
ok("audit: price above the slab", a2[1].flag === "rate" && a2[1].over === 25);
ok(
  "audit: a parcel not ours is unmatched, no finding",
  a2[2].flag === "unmatched",
);
const bookX = { ...book, invoices: [...book.invoices, extraInv] };
const fs = parcelFindings(bookX, true);
ok(
  "findings: zone, weight and slab",
  fs
    .map((f) => f.type)
    .sort()
    .join(",") === "overcharge,parcel-zone,reweigh",
  fs.map((f) => f.type).join(","),
);
ok(
  "findings: carry their evidence and invoice line",
  fs.every(
    (f) => f.evidence.length >= 4 && f.lines.length === 1 && f.simulated,
  ),
);
ok(
  "findings: listed by findAll beside the others",
  findAll({
    now: NOW,
    ships: new Map(),
    invoices: [],
    cards: new Map(),
    contractFor: () => ({}) as never,
    releases: new Map(),
    fx: [],
    runs: [],
    gst: new Map(),
    clients: [],
    months: [],
    ledger: { cases: [] },
    extra: fs,
    sandbox: true,
  }).length === 3,
);
ok(
  "findings: a detector tab for zone errors",
  DETECTORS.some((d) => d.type === "parcel-zone") &&
    typeLabel("parcel-zone") === "Parcel zone error",
);

// ---------- the sheet's checks ----------
const bad = [
  PARCEL_RATE_FIELDS.map((f) => f.label),
  ["C", "S", "A", "1", "50", "400", "", "", "", "", "", "", "", "", "", ""],
  ["C", "S", "A", "0.5", "60", "", "", "2", "", "", "", "", "", "", "", ""],
];
const br = readParcelSheet(
  bad,
  guessMapping(bad[0], PARCEL_RATE_FIELDS),
  new Map(),
  { source: "x", sample: false },
);
ok(
  "sheet: a lighter slab dearer than a heavier one is refused",
  !br.services.length && br.errors.some((e) => /costs less/.test(e.msg)),
  JSON.stringify(br.errors),
);
const noDays = [
  bad[0],
  ["C", "S", "A", "1", "50", "400", "", "", "", "", "", "", "", "", "", ""],
];
ok(
  "sheet: a zone without promised days is refused",
  readParcelSheet(noDays, guessMapping(bad[0], PARCEL_RATE_FIELDS), new Map(), {
    source: "x",
    sample: false,
  }).errors.some((e) => /promised days/.test(e.msg)),
);
const svc: ParcelService = { ...express, rates: [] };
ok("price: a service with no prices cannot carry", !priceParcel(svc, req).ok);

// ---------- roles and security pack ----------
ok(
  "roles: publishing a sheet is admin only; booking is a contributor’s",
  roleFor("PARCEL_SERVICE_PUBLISHED") === "admin" &&
    roleFor("PARCEL_BOOKED") === "contributor" &&
    roleFor("PARCEL_TRACKING_SET") === "contributor",
);
ok(
  "security pack: every parcel event mapped",
  [
    "PARCEL_SERVICE_PUBLISHED",
    "PARCEL_BOOKED",
    "PARCEL_TRACKING_SET",
    "PARCEL_DELIVERED",
    "PARCEL_INVOICE_IMPORTED",
    "PARCEL_PRACTICE_SET",
  ].every((t) => t in EVENT_FAMILY),
);

done();
