// Uncovered stable exports of parcel.ts and lanes.ts (#1128): the helpers and constants the worked-example
// tests (parceltest.ts, lanetest.ts) never import directly. Stable properties only; no behaviour change.
import { ok, done } from "./_ok";
import {
  AUDIT_FLAG_LABEL,
  PARCEL_EVENT_FAMILY,
  PARCEL_INVOICE_MAX_LINES,
  PARCEL_MAX_PIECES,
  PARCEL_RATE_FIELDS,
  PARCEL_SHEET_HEADER,
  PARCEL_SHEET_MAX_ROWS,
  PARCEL_TOL_INR,
  SAMPLE_PARCEL_NOTE,
  cleanPin,
  deliveredOf,
  parcelCode,
  pinError,
  serviceErrors,
  serviceId,
  serviceName,
  type AuditFlag,
  type ParcelBook,
  type ParcelEvent,
  type ParcelService,
  type ParcelState,
} from "../../src/kernel/parcel";
import {
  LANES,
  LANE_ID,
  LANE_MODES,
  MAX_LEGS,
  allLanes,
  applyLanes,
  laneBook,
  laneById,
  laneDuration,
  laneEnds,
  laneFrom,
  laneLegTemplates,
  laneServes,
  laneTo,
  lanesFor,
  legMilestones,
  profileLabel,
  type Lane,
  type LaneBook,
  type LaneLeg,
} from "../../src/kernel/lanes";
import { PROFILES } from "../../src/kernel/samplelanes";

const H = 3600_000;

// ---------- parcel: service identity ----------
ok("serviceId is PS plus eight capitals/digits, and stable", /^PS[0-9A-Z]{8}$/.test(serviceId("Acme Couriers", "Express")) && serviceId("Acme Couriers", "Express") === serviceId("Acme Couriers", "Express"));
ok("serviceId ignores case and surrounding space", serviceId("  acme couriers ", "EXPRESS") === serviceId("Acme Couriers", "Express"));
ok("serviceId separates carrier from service", serviceId("Acme", "Express") !== serviceId("Express", "Acme") && serviceId("Acme", "Express") !== serviceId("Acme", "Standard"));
ok("serviceName joins carrier and service", serviceName({ carrier: "Acme", service: "Express" }) === "Acme Express");

// ---------- parcel: pincodes ----------
ok("cleanPin drops spaces and upper-cases", cleanPin(" sw1a 1aa ") === "SW1A1AA" && cleanPin("400 001") === "400001");
ok("cleanPin is idempotent", cleanPin(cleanPin(" ab\t12 cd ")) === cleanPin(" ab\t12 cd "));
ok("pinError accepts 3 to 10 letters and digits", pinError("400001") === null && pinError("110") === null && pinError("ABCDEFGHIJ") === null && pinError("sw1a 1aa") === null);
ok("pinError asks for a pincode when blank", pinError("") === "Give a pincode or postcode." && pinError("   ") === "Give a pincode or postcode.");
ok("pinError refuses short, long and punctuated pins, naming the input", pinError("12") === '"12" is not a pincode or postcode.' && pinError("ABCDEFGHIJK") !== null && pinError("400-001") !== null);

// ---------- parcel: service checks ----------
const svc: ParcelService = {
  id: serviceId("Acme", "Express"),
  carrier: "Acme",
  service: "Express",
  divisor: 5000,
  roundKg: 0.5,
  fuelPct: 10,
  codPct: 2,
  codMin: 50,
  zones: [{ zone: "A", to: "400" }],
  rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 100 }, { upToKg: 5, price: 300 }], extra: { stepKg: 1, price: 40 }, days: 2 }],
  version: 1,
  source: "test",
};
const errs = (p: Partial<ParcelService>) => serviceErrors({ ...svc, ...p });
const has = (p: Partial<ParcelService>, word: string) => errs(p).some((x) => x.includes(word));
ok("a sound service has no errors", serviceErrors(svc).length === 0, serviceErrors(svc).join(" "));
ok("carrier and service are needed", has({ carrier: " " }, "carrier and service") && has({ service: "" }, "carrier and service"));
ok("divisor bounds are 1,000 to 10,000 inclusive", errs({ divisor: 1000 }).length === 0 && errs({ divisor: 10000 }).length === 0 && has({ divisor: 999 }, "divisor") && has({ divisor: 10001 }, "divisor") && has({ divisor: NaN }, "divisor"));
ok("rounding and fuel bounds", errs({ roundKg: 5, fuelPct: 100 }).length === 0 && has({ roundKg: 0 }, "rounding") && has({ roundKg: 5.1 }, "rounding") && has({ fuelPct: -1 }, "fuel") && has({ fuelPct: 101 }, "fuel"));
ok("COD bounds", errs({ codPct: 20, codMin: 0 }).length === 0 && has({ codPct: 21 }, "COD") && has({ codPct: -1 }, "COD") && has({ codMin: -1 }, "COD"));
ok("a service with no priced zone, and a zone with pincodes but no prices", has({ rates: [] }, "no zone has a price") && has({ rates: [] }, "zone A has pincodes but no prices"));
ok("a priced zone with no pincodes", has({ zones: [] }, "zone A has prices but no pincodes"));
ok("a zone with no slab", has({ rates: [{ zone: "A", slabs: [], days: 1 }] }, "no slab"));
ok("slab weights and prices must be sound", has({ rates: [{ zone: "A", slabs: [{ upToKg: 0, price: 10 }], days: 1 }] }, "weight above 0") && has({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: -1 }], days: 1 }] }, "weight above 0"));
ok("slab weights rise and heavier never costs less", has({ rates: [{ zone: "A", slabs: [{ upToKg: 2, price: 10 }, { upToKg: 2, price: 20 }], days: 1 }] }, "repeat") && has({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 200 }, { upToKg: 5, price: 100 }], days: 1 }] }, "costs less"));
ok("equal slab prices are allowed", errs({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 100 }, { upToKg: 5, price: 100 }], days: 0 }] }).length === 0);
ok("extra step and promised days bounds", has({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 10 }], extra: { stepKg: 0, price: 5 }, days: 1 }] }, "extra step") && has({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 10 }], days: 61 }] }, "promised days") && has({ rates: [{ zone: "A", slabs: [{ upToKg: 1, price: 10 }], days: -1 }] }, "promised days"));
ok("repeated errors are reported once", (() => { const e = errs({ rates: [{ zone: "A", slabs: [{ upToKg: 0, price: -1 }, { upToKg: 0, price: -2 }], days: 1 }] }); return e.length === new Set(e).size; })());

// ---------- parcel: constants, families, labels ----------
const eventTypes: ParcelEvent["type"][] = ["PARCEL_SERVICE_PUBLISHED", "PARCEL_BOOKED", "PARCEL_TRACKING_SET", "PARCEL_DELIVERED", "PARCEL_INVOICE_IMPORTED", "PARCEL_PRACTICE_SET"];
ok("every parcel event type has a security family, and no extras", Object.keys(PARCEL_EVENT_FAMILY).sort().join() === [...eventTypes].sort().join() && eventTypes.every((t) => typeof PARCEL_EVENT_FAMILY[t] === "string" && PARCEL_EVENT_FAMILY[t].length > 0));
ok("tracking and delivery share the shipments family", PARCEL_EVENT_FAMILY.PARCEL_TRACKING_SET === PARCEL_EVENT_FAMILY.PARCEL_DELIVERED);
ok("parcel limits", PARCEL_MAX_PIECES === 50 && PARCEL_SHEET_MAX_ROWS === 3000 && PARCEL_INVOICE_MAX_LINES === 1500 && PARCEL_TOL_INR === 1);
const flags: AuditFlag[] = ["ok", "zone", "weight", "rate", "unmatched", "no-sheet"];
ok("every audit flag has a distinct label, and no extras", Object.keys(AUDIT_FLAG_LABEL).sort().join() === [...flags].sort().join() && new Set(flags.map((f) => AUDIT_FLAG_LABEL[f])).size === flags.length && flags.every((f) => AUDIT_FLAG_LABEL[f].length > 0));
ok("the sample note says the rates are made up", /made-up/.test(SAMPLE_PARCEL_NOTE) && /not real rates/.test(SAMPLE_PARCEL_NOTE));
ok("the sheet header is the rate-field labels, unique and non-empty", PARCEL_SHEET_HEADER.join() === PARCEL_RATE_FIELDS.map((f) => f.label).join() && new Set(PARCEL_SHEET_HEADER).size === PARCEL_SHEET_HEADER.length && PARCEL_SHEET_HEADER.every((h) => h.length > 0));
ok("parcelCode names ref and piece position", parcelCode("P-1", 2, 3) === "4PLP/P-1/2/3" && parcelCode("P-1", 1, 1) === "4PLP/P-1/1/1");

// ---------- parcel: deliveredOf ----------
const parcel = (id: string, service: string, dueBy: number, deliveredAt?: number) =>
  ({ id, serviceId: service, dueBy, ...(deliveredAt != null ? { deliveredAt } : {}) }) as unknown as ParcelState;
const book: ParcelBook = {
  services: new Map(),
  versions: new Map(),
  parcels: new Map([
    ["a", parcel("a", "S1", 100, 90)],
    ["b", parcel("b", "S1", 200)],
    ["c", parcel("c", "S2", 300, 310)],
    ["d", parcel("d", "S1", 400, 450)],
  ]),
  invoices: [],
};
ok("deliveredOf keeps only that service's delivered parcels, due and delivered times only", JSON.stringify(deliveredOf(book, "S1")) === JSON.stringify([{ dueBy: 100, deliveredAt: 90 }, { dueBy: 400, deliveredAt: 450 }]));
ok("deliveredOf is empty for an unknown service and an empty book", deliveredOf(book, "NOPE").length === 0 && deliveredOf({ ...book, parcels: new Map() }, "S1").length === 0);

// ---------- lanes: constants and id shape ----------
ok("lane modes and leg cap", LANE_MODES.join() === "ocean,air,road,warehouse" && MAX_LEGS === 8);
ok("LANE_ID accepts 2 to 24 capitals, digits, dashes and underscores", LANE_ID.test("AB") && LANE_ID.test("NSA-PNQ_2") && LANE_ID.test("A".repeat(24)));
ok("LANE_ID refuses lowercase, one character, over-long, spaces and a leading dash", !LANE_ID.test("ab") && !LANE_ID.test("A") && !LANE_ID.test("A".repeat(25)) && !LANE_ID.test("A B") && !LANE_ID.test("-AB"));

// ---------- lanes: ends and client openness ----------
const lane: Lane = {
  id: "NSA-PNQ",
  label: "Import ocean Shanghai to Pune",
  legs: [
    { mode: "ocean", from: "CNSHA", to: "INNSA", transitH: 380, customs: true },
    { mode: "road", from: "INNSA", to: "PNQ", transitH: 14 },
  ],
};
const single: Lane = { id: "PNQ-GGN", label: "Pune to Gurugram", clients: ["ACME"], legs: [{ mode: "road", from: "PNQ", to: "GGN", transitH: 30 }] };
ok("laneFrom and laneTo read the outer leg ends", laneFrom(lane) === "CNSHA" && laneTo(lane) === "PNQ" && laneFrom(single) === "PNQ" && laneTo(single) === "GGN");
ok("a lane with no clients named serves everyone", laneServes(lane) && laneServes(lane, "ANYONE") && laneServes({ ...lane, clients: [] }, "ANYONE"));
ok("a client lane serves only its clients, and anyone when no client is asked", laneServes(single, "ACME") && !laneServes(single, "KES") && laneServes(single));

// ---------- lanes: leg milestones ----------
const codes = (leg: LaneLeg, isLast = true) => legMilestones(leg, 0, isLast).ms.map((m) => m.code).join();
ok("a last road leg picks up and delivers", codes({ mode: "road", from: "PNQ", to: "GGN", transitH: 30 }) === "PICKED_UP,DELIVERED" && legMilestones({ mode: "road", from: "PNQ", to: "GGN", transitH: 30 }, 1000, true).end === 1000 + 30 * H);
ok("a road leg that is not last arrives instead", codes({ mode: "road", from: "INNSA", to: "PNQ", transitH: 14 }, false) === "PICKED_UP,ARRIVED");
ok("a warehouse stay defaults to 72 hours at one site", codes({ mode: "warehouse", from: "BHW", to: "BHW", transitH: 0 }) === "WH_IN,WH_OUT" && legMilestones({ mode: "warehouse", from: "BHW", to: "BHW", transitH: 0 }, 0, false).end === 72 * H);
ok("a warehouse stay honours its dwell", legMilestones({ mode: "warehouse", from: "BHW", to: "BHW", transitH: 0, dwellH: 24 }, 5 * H, false).end === 29 * H);
ok("an ocean leg with customs clears before it is available", codes(lane.legs[0], false) === "RECEIVED,LOADED,DEPARTED,ARRIVED,DISCHARGED,CUSTOMS_CLEARED,AVAILABLE" && legMilestones(lane.legs[0], 0, false).end === (48 + 380 + 14 + 36 + 8) * H);
ok("an ocean leg without customs skips clearance and ends 36 hours sooner", codes({ ...lane.legs[0], customs: false }, false) === "RECEIVED,LOADED,DEPARTED,ARRIVED,DISCHARGED,AVAILABLE" && legMilestones(lane.legs[0], 0, false).end - legMilestones({ ...lane.legs[0], customs: false }, 0, false).end === 36 * H);
ok("an air leg with customs ends 14 hours later than without", codes({ mode: "air", from: "DEL", to: "FRA", transitH: 9, customs: true }, false) === "RECEIVED,DEPARTED,ARRIVED,CUSTOMS_CLEARED,AVAILABLE" && legMilestones({ mode: "air", from: "DEL", to: "FRA", transitH: 9, customs: true }, 0, false).end - legMilestones({ mode: "air", from: "DEL", to: "FRA", transitH: 9 }, 0, false).end === 14 * H);
ok("milestones are in time order, at whole ms, ending at the leg end", (["ocean", "air", "road", "warehouse"] as const).every((mode) => {
  const { ms, end } = legMilestones({ mode, from: "AAA", to: "BBB", transitH: 10, customs: true, dwellH: 10 }, 1234, true);
  return ms.every((m, i) => Number.isInteger(m.plannedAt) && (i === 0 || m.plannedAt >= ms[i - 1].plannedAt)) && ms[ms.length - 1].plannedAt === Math.round(end);
}));
ok("milestones name the leg's places", legMilestones(lane.legs[0], 0, false).ms.every((m) => m.locationId === "CNSHA" || m.locationId === "INNSA") && legMilestones({ mode: "road", from: "PNQ", to: "GGN", transitH: 1 }, 0, true).ms[1].locationId === "GGN");

// ---------- lanes: the book ----------
applyLanes([], true);
ok("the sandbox book is the sample lanes", LANES.length === PROFILES.length && LANES.map((l) => l.id).join() === PROFILES.map((p) => p.id).join() && allLanes() === LANES);
ok("laneEnds is every lane's outer ends, no duplicates", (() => { const ends = laneEnds(); return LANES.every((l) => ends.has(laneFrom(l)) && ends.has(laneTo(l))) && ends.size <= 2 * LANES.length && [...ends].every((e) => typeof e === "string" && e.length > 0); })());
const bookSeam: LaneBook = laneBook;
ok("laneBook is the same lookups under seam names", Object.keys(laneBook).sort().join() === "all,between,byId,duration,label,legs" && laneBook.all === allLanes && laneBook.byId === laneById && laneBook.between === lanesFor && laneBook.legs === laneLegTemplates && laneBook.duration === laneDuration && laneBook.label === profileLabel);
ok("laneBook resolves a sample lane and refuses an unknown one", bookSeam.byId(PROFILES[0].id)?.id === PROFILES[0].id && bookSeam.byId("NOPE") === undefined && bookSeam.duration("NOPE") === 0 && bookSeam.legs("NOPE").length === 0 && bookSeam.label() === "Manual" && bookSeam.label("NOPE") === "NOPE");
applyLanes([], false);
ok("a live book with no team lanes is empty, in place", LANES.length === 0 && allLanes() === LANES && laneEnds().size === 0 && laneBook.all().length === 0);
applyLanes([], true);
ok("restoring the sandbox brings the sample lanes back", LANES.length === PROFILES.length && laneEnds().size > 0);

done();
