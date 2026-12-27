// The stable exports of weather.ts and findings.ts that weathertest/findingstest do not name
// directly: place lookup from sheet text and region names, which lanes a warning sits on, when
// flights are grounded, the warning window in words, and on the findings side the month list,
// lane volumes, tier choice, our weight, the release key and the post-payment pack. Pure inputs
// only — no live weather, provider or network call, and nothing already covered elsewhere.
import { ok, done } from './_ok';
import {
  findPlaces,
  laneWarnings,
  placesNamed,
  weatherGroundsFlights,
  windowText,
  MAX_AREA_KM,
  MAX_WARNING_DAYS,
  WEATHER_EVENT_FAMILY,
  WEATHER_KINDS,
  WEATHER_KIND_LABEL,
  WEATHER_LEVELS,
  WEATHER_LEVEL_LABEL,
  WEATHER_PORT_H,
  WEATHER_ROAD_SHARE,
  type WeatherWarning,
} from '../../src/kernel/weather';
import {
  fullMonths,
  laneVolumes,
  ourWeight,
  postPaymentPack,
  releaseKey,
  tierFor,
  AIR_KG_PER_CBM,
  DETECTORS,
  FINDING_EVENT_FAMILY,
  GST_FIELDS,
  GST_NOTE,
  GST_ROWS_MAX,
  INDEX_TOL,
  REWEIGH_TOL,
  RULE_LABEL,
  type VolumeTiers,
} from '../../src/kernel/findings';
import type { Lane } from '../../src/kernel/lanes';
import type { LegState, MilestoneState, ShipmentState } from '../../src/kernel/types';
import type { CardState, InvoiceState, LineMatch } from '../../src/kernel/audit';
import type { Doc } from '../../src/kernel/docs';
import type { ProductMaster } from '../../src/kernel/product';

const D = 864e5;
const T = Date.UTC(2026, 9, 5); // 5 October 2026
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------- weather constants ----------
ok('weather kinds and levels keep their order', eq(WEATHER_KINDS, ['rain', 'flood', 'cyclone', 'fog', 'heat']) && eq(WEATHER_LEVELS, ['yellow', 'orange', 'red']));
ok(
  'every kind and level has its label',
  eq(Object.keys(WEATHER_KIND_LABEL), WEATHER_KINDS) &&
    eq(Object.keys(WEATHER_LEVEL_LABEL), WEATHER_LEVELS) &&
    WEATHER_KIND_LABEL.rain === 'Heavy rain' &&
    WEATHER_KIND_LABEL.fog === 'Dense fog' &&
    WEATHER_LEVEL_LABEL.red === 'Red (take action)',
);
ok('warning limits and event family are the published ones', MAX_WARNING_DAYS === 21 && MAX_AREA_KM === 500 && eq(WEATHER_EVENT_FAMILY, { WEATHER_WARNING_SET: 'radar' }));
ok(
  'road share and port hours rise with the level, for every kind',
  WEATHER_KINDS.every(
    (k) =>
      WEATHER_ROAD_SHARE[k].yellow <= WEATHER_ROAD_SHARE[k].orange &&
      WEATHER_ROAD_SHARE[k].orange <= WEATHER_ROAD_SHARE[k].red &&
      WEATHER_PORT_H[k].yellow <= WEATHER_PORT_H[k].orange &&
      WEATHER_PORT_H[k].orange <= WEATHER_PORT_H[k].red,
  ),
);
ok(
  'the delay anchors stay put: orange rain 25% on roads, red rain 40 h at a port, heat never holds a vessel',
  WEATHER_ROAD_SHARE.rain.orange === 0.25 && WEATHER_PORT_H.rain.red === 40 && WEATHER_KINDS.every((k) => k === 'heat' || WEATHER_PORT_H[k].red > 0) && WEATHER_LEVELS.every((l) => WEATHER_PORT_H.heat[l] === 0),
);

// ---------- findPlaces / placesNamed ----------
ok('places are found by id, code or name, case aside, and repeats collapse', eq(findPlaces('pnq; IN-PNQ-P1, Pune plant | Chennai port'), { ids: ['PNQ', 'INMAA'], unknown: [] }));
ok('unknown places keep their spelling, beside the known ones', eq(findPlaces('PNQ, Atlantis; nowhere Town'), { ids: ['PNQ'], unknown: ['Atlantis', 'nowhere Town'] }));
ok('blank text and stray separators find nothing', eq(findPlaces(''), { ids: [], unknown: [] }) && eq(findPlaces(' ; , | '), { ids: [], unknown: [] }));
ok('a partial place name is not a match', eq(findPlaces('Pune'), { ids: [], unknown: ['Pune'] }));
ok('a region names the places whose name holds it as a word', eq(placesNamed('Pune district'), ['PNQ']) && eq(placesNamed('Mumbai'), ['BOM']));
ok('Chennai finds the port and the airport, in record order', eq(placesNamed('Chennai coast'), ['INMAA', 'MAA']) && eq(placesNamed('Chennai port'), ['INMAA', 'MAA']));
ok('generic or short region words name no place', eq(placesNamed('port region'), []) && eq(placesNamed('Goa district'), []) && eq(placesNamed(''), []));

// ---------- weatherGroundsFlights / windowText ----------
ok(
  'only fog and cyclone ground flights, and only at orange or red',
  WEATHER_KINDS.every((kind) =>
    WEATHER_LEVELS.every((level) => weatherGroundsFlights({ kind, level }) === ((kind === 'fog' || kind === 'cyclone') && level !== 'yellow')),
  ),
);
const thu = Date.UTC(2026, 11, 17, 4, 30); // Thursday 17 Dec 2026, 10:00 in India
ok('a one-day window is one date, in India time', windowText(thu, Date.UTC(2026, 11, 17, 18, 30)) === 'Thu 17 Dec');
ok('a longer window reads from-date to to-date, the end exclusive', windowText(thu, thu + 2 * D) === 'Thu 17 Dec to Sat 19 Dec');
ok('an evening UTC start is already the next day in India', windowText(Date.UTC(2026, 11, 17, 19, 0), Date.UTC(2026, 11, 18, 18, 30)) === 'Fri 18 Dec');

// ---------- laneWarnings ----------
const warn = (id: string, places: string[], from: number, to: number): WeatherWarning => ({
  id,
  region: id,
  places,
  kind: 'rain',
  level: 'orange',
  from,
  to,
  source: 'IMD',
  issuedAt: T,
});
const lanes: Lane[] = [
  { id: 'L-ROAD', label: 'Pune to Bhiwandi', legs: [{ mode: 'road', from: 'PNQ', to: 'BHW', transitH: 5 }] },
  { id: 'L-SEA', label: 'Singapore to Chennai', legs: [{ mode: 'ocean', from: 'SGSIN', to: 'INMAA', transitH: 100 }] },
  { id: 'L-FAR', label: 'Bhiwandi to Gurugram', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 30 }] },
];
const now = T + 10 * D;
const later = warn('wx-later', ['PNQ'], now + 2 * D, now + 4 * D);
const sooner = warn('wx-sooner', ['PNQ'], now + D, now + 3 * D);
const underWay = warn('wx-now', ['INMAA'], now - D, now + D);
const expired = warn('wx-gone', ['PNQ'], now - 3 * D, now);
const idle = warn('wx-idle', ['DEL'], now + D, now + 2 * D);
const onLanes = laneWarnings([later, expired, idle, underWay, sooner], lanes, now);
ok('warnings sit on the lanes they touch, soonest first', eq(onLanes.get('L-ROAD')?.map((w) => w.id), ['wx-sooner', 'wx-later']));
ok('a warning under way on a port sits on its sea lane', eq(onLanes.get('L-SEA')?.map((w) => w.id), ['wx-now']));
ok('expired (ending exactly now) and idle warnings sit on no lane', !onLanes.has('L-FAR') && [...onLanes.values()].flat().every((w) => w.id !== 'wx-gone' && w.id !== 'wx-idle') && onLanes.size === 2);
ok('no warnings, no lanes', laneWarnings([], lanes, now).size === 0);

// ---------- findings constants ----------
ok('finding event families are the published ones', eq(FINDING_EVENT_FAMILY, { CONTAINER_RELEASED: 'shipments', GST_STATEMENT_IMPORTED: 'audit' }));
ok(
  'every detector rule has a label, and detector types are unique',
  DETECTORS.every((d) => d.label && d.rules.every((r) => !!RULE_LABEL[r])) && new Set(DETECTORS.map((d) => d.type)).size === DETECTORS.length,
);
ok('rule labels keep their plain words', RULE_LABEL['tier-missed'] === 'Volume tier not applied' && RULE_LABEL['post-payment'] === 'Monthly post-payment audit');
ok(
  'tolerances and caps stay put',
  Math.abs(AIR_KG_PER_CBM - 1000000 / 6000) < 1e-9 && eq(REWEIGH_TOL, { pct: 0.02, kg: 5 }) && eq(INDEX_TOL, { pct: 0.005, inr: 50 }) && GST_ROWS_MAX === 600,
);
ok(
  'GST statement fields keep their order, invoice number the only required one',
  eq(GST_FIELDS.map((f) => f.key), ['gstin', 'supplier', 'invoiceNo', 'date', 'taxable', 'igst', 'cgst', 'sgst', 'tax']) &&
    eq(GST_FIELDS.filter((f) => 'required' in f && f.required).map((f) => f.key), ['invoiceNo']) &&
    GST_FIELDS.every((f) => f.aliases.length > 0) &&
    GST_NOTE.includes('not tax advice'),
);

// ---------- releaseKey / fullMonths / tierFor ----------
ok('a release key names the shipment and leg', releaseKey('S1', 2) === 'S1:2' && releaseKey('S1', 2) !== releaseKey('S1', 3) && releaseKey('S1', 2) !== releaseKey('S2', 2));
ok('full months run newest first across the year end', eq(fullMonths(Date.UTC(2027, 0, 15), 3), ['2026-12', '2026-11', '2026-10']));
ok('the current month is never a full month, and none asked is none given', eq(fullMonths(Date.UTC(2026, 11, 1), 1), ['2026-11']) && eq(fullMonths(Date.UTC(2026, 11, 31, 23), 0), []));
const tiers: VolumeTiers = { unit: 'shipments', period: 'month', tiers: [{ from: 10, discountPct: 5 }, { from: 2, discountPct: 3 }, { from: 5, discountPct: 4 }] };
ok('the tier is the highest threshold reached, boundary included', tierFor(tiers, 1) === null && tierFor(tiers, 2)?.discountPct === 3 && tierFor(tiers, 4)?.discountPct === 3 && tierFor(tiers, 5)?.discountPct === 4 && tierFor(tiers, 100)?.discountPct === 5);
ok('choosing a tier leaves the card order as written', eq(tiers.tiers.map((t) => t.from), [10, 2, 5]));

// ---------- shipment fixtures ----------
const ms = (code: string, plannedAt: number, act?: number): MilestoneState => ({ code, plannedAt, locationId: 'X', ...(act != null ? { act } : {}) }) as MilestoneState;
const leg = (seq: number, mode: string, partyId: string, from: string, to: string, milestones: MilestoneState[], details: Record<string, unknown> = {}): LegState =>
  ({ seq, mode, partyId, from, to, milestones, details, status: 'done' }) as unknown as LegState;
const ship = (id: string, legs: LegState[], plan: Partial<ShipmentState['plan']> = {}): ShipmentState =>
  ({
    id,
    plan: { ref: `4PL-${id}`, clientId: 'KES', refs: {}, weightKg: 1000, pieces: 1, ...plan },
    legs,
    modes: legs.map((l) => l.mode),
    plannedEta: T,
    podUploaded: true,
  }) as unknown as ShipmentState;
const road = (id: string, party: string, start: number | null, plan: Partial<ShipmentState['plan']> = {}) =>
  ship(id, [leg(1, 'road', party, 'PNQ', 'BHW', [ms('PICKED_UP', start ?? T, start ?? undefined), ms('DELIVERED', (start ?? T) + D, start == null ? undefined : start + D)], { lr: `LR${id}` })], plan);

// ---------- laneVolumes ----------
const vols = laneVolumes([
  road('V1', 'TCI', T),
  road('V2', 'TCI', T + 3 * D),
  road('V3', 'TCI', Date.UTC(2026, 10, 2)),
  road('V4', 'VRL', T),
  road('V5', 'TCI', null),
  ship('V6', [
    leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T)]),
    leg(2, 'road', 'TCI', 'BHW', 'GGN', [ms('PICKED_UP', T + D, T + D)]),
  ]),
]);
ok('volumes count started legs by carrier, lane and month of the leg start', vols.get('rc:TCI:PNQ:BHW|2026-10') === 3 && vols.get('rc:TCI:PNQ:BHW|2026-11') === 1 && vols.get('rc:VRL:PNQ:BHW|2026-10') === 1);
ok('each leg of a shipment counts, and a leg not started counts nowhere', vols.get('rc:TCI:BHW:GGN|2026-10') === 1 && [...vols.values()].reduce((a, b) => a + b, 0) === 6);
ok('no shipments, no volumes', laneVolumes([]).size === 0);

// ---------- ourWeight ----------
const doc = (name: string, value: string): Doc => ({ id: name, name, kind: 'AWB', sha256: 'x', by: 'rules', fields: { grossWeightKg: { value, evidence: value } }, excerpt: '' }) as unknown as Doc;
const master: ProductMaster = {
  items: new Map([
    ['BIG', { sku: 'BIG', grossKg: 100, l: 1, w: 1, h: 1, unitsPer: 1 }],
    ['BOX', { sku: 'BOX', grossKg: 10, l: 0.5, w: 0.5, h: 0.4, unitsPer: 3 }],
    ['NOGROSS', { sku: 'NOGROSS', l: 1, w: 1, h: 1 }],
  ]),
  categories: new Map(),
  samples: false,
};
const booking = ourWeight(road('W1', 'TCI', T), 'road');
ok('with nothing on file the booking weight stands', booking.grossKg === 1000 && booking.basis === 'booking' && booking.chargeableKg === 1000 && booking.volumeKg === undefined && booking.notes[0].includes('booking'));
const fromDocs = ourWeight(road('W2', 'TCI', T), 'road', [doc('packing list', '900'), doc('air waybill', '1140'), doc('blank', '0'), doc('smudged', 'x')]);
ok('the documents win, at the highest weight they give', fromDocs.grossKg === 1140 && fromDocs.basis === 'documents' && fromDocs.notes[0].includes('air waybill') && fromDocs.notes[0].includes('highest of 2 documents'));
const bigAir = ship('W3', [leg(1, 'air', 'EK', 'BOM', 'FRA', [ms('DEPARTED', T, T)])], { lines: [{ sku: 'BIG', qty: 10 }] as never });
const byVolume = ourWeight(bigAir, 'air', undefined, master);
ok(
  'air volume weight from the product master can outweigh the gross',
  byVolume.basis === 'product master' && byVolume.grossKg === 1000 && Math.abs((byVolume.volumeKg ?? 0) - 10 * AIR_KG_PER_CBM) < 1e-6 && byVolume.chargeableKg === byVolume.volumeKg,
);
ok('the same shipment by road carries no volume weight', ourWeight(bigAir, 'road', undefined, master).volumeKg === undefined && ourWeight(bigAir, 'road', undefined, master).chargeableKg === 1000);
const boxed = ship('W4', [leg(1, 'road', 'TCI', 'PNQ', 'BHW', [ms('PICKED_UP', T, T)])], { lines: [{ sku: 'BOX', qty: 10 }] as never });
ok('packages round up by units per package', ourWeight(boxed, 'road', undefined, master).grossKg === 40);
const incomplete = ship('W5', [leg(1, 'air', 'EK', 'BOM', 'FRA', [ms('DEPARTED', T, T)])], { lines: [{ sku: 'BIG', qty: 1 }, { sku: 'NOGROSS', qty: 1 }] as never });
const fellBack = ourWeight(incomplete, 'air', undefined, master);
ok('a line the master cannot weigh falls back to the booking, volume still counted', fellBack.basis === 'booking' && fellBack.grossKg === 1000 && Math.abs((fellBack.volumeKg ?? 0) - 2 * AIR_KG_PER_CBM) < 1e-6);
const docOverVolume = ourWeight(bigAir, 'air', [doc('air waybill', '2000')], master);
ok('a heavier document gross beats the volume weight', docOverVolume.basis === 'documents' && docOverVolume.chargeableKg === 2000 && (docOverVolume.volumeKg ?? 0) > 0);

// ---------- postPaymentPack ----------
const card = (extra: Partial<CardState> = {}): CardState =>
  ({
    id: 'rc:TCI:PNQ:BHW',
    version: 1,
    partyId: 'TCI',
    from: 'PNQ',
    to: 'BHW',
    mode: 'road',
    ccy: 'INR',
    basis: 'trip',
    base: { '*': 20000, '40HC': 30000 },
    charges: [{ code: 'THC', amount: 500, ccy: 'INR', per: 'shipment' }],
    demurrage: { freeDays: 4, perDay: 100, ccy: 'INR' },
    validFrom: 0,
    validTo: 8.64e15,
    publishedBy: 'u',
    publishedAt: 0,
    history: [],
    ...extra,
  }) as CardState;
const match = (n: number, sid: string, amount: number, extra: Partial<LineMatch> = {}): LineMatch =>
  ({ n, code: 'BASE', description: '', ref: `LR${sid}`, amount, status: 'ok', variance: 0, why: '', shipmentId: sid, legSeq: 1, ...extra }) as LineMatch;
const invoice = (id: string, matches: LineMatch[], extra: Partial<InvoiceState> = {}): InvoiceState =>
  ({
    id,
    partyId: 'TCI',
    number: `TCI-${id}`,
    date: T + 10 * D,
    ccy: 'INR',
    lines: matches.map(({ n, code, description, ref, amount }) => ({ n, code, description, ref, amount })),
    total: matches.reduce((a, m) => a + m.amount, 0),
    matches,
    holds: [],
    status: 'Approved',
    approvedAmount: matches.reduce((a, m) => a + m.amount, 0),
    overbilled: 0,
    overbilledInr: 0,
    receivedAt: T,
    receivedBy: 'u',
    source: 'manual',
    usesCardsBy: [],
    ...extra,
  }) as unknown as InvoiceState;
const packShips = new Map([
  ['P1', road('P1', 'TCI', T)],
  ['P2', road('P2', 'TCI', T + D, { clientId: 'AUR' })],
  ['P3', road('P3', 'TCI', null)],
]);
const packInvoices = [
  invoice('A1', [match(1, 'P1', 23000), match(2, 'P1', 500, { code: 'THC', description: 'Terminal handling' })]),
  invoice('A2', [match(1, 'P2', 23000)]),
  invoice('A3', [match(1, 'P1', 23000)], { approvedAmount: 20000 }),
  invoice('A4', [match(1, 'P1', 23000)], { date: Date.UTC(2026, 10, 10) }),
  invoice('A5', [match(1, 'P3', 20000)], { status: 'Exported' }),
];
const { pack, rows } = postPaymentPack('KES', '2026-10', { ships: packShips, invoices: packInvoices, cards: new Map([[card().id, card()]]), taken: new Set(['A1:2']) });
ok('the pack holds the paid-in-full lines for the client and month, taken lines left out', eq(rows, [{ invoiceId: 'A1', invoiceNumber: 'TCI-A1', n: 1 }, { invoiceId: 'A5', invoiceNumber: 'TCI-A5', n: 1 }]));
ok(
  'each pack line names carrier, places, charge and service date',
  pack.lines.length === 2 &&
    pack.lines[0].row === 1 &&
    pack.lines[0].carrier === 'TCI Freight' &&
    pack.lines[0].origin === 'Pune plant' &&
    pack.lines[0].destination === 'Bhiwandi DC' &&
    pack.lines[0].charge === 'Base freight' &&
    pack.lines[0].amount === 23000 &&
    pack.lines[0].serviceDate === T &&
    pack.lines[1].serviceDate === T,
);
ok('the pack is labelled with its month and never simulated', pack.simulated === false && eq(pack.files, ['Paid invoices, 2026-10']));
ok(
  'rates come from the card once: base by equipment, charges and demurrage',
  eq(
    pack.rates.map((r) => [r.code, r.equipment, r.per, r.rate]),
    [
      ['BASE', '', 'trip', 20000],
      ['BASE', '40HC', 'trip', 30000],
      ['THC', '', 'shipment', 500],
      ['DEMURRAGE', '', 'day', 100],
    ],
  ) && pack.rates.every((r) => r.carrier === 'TCI Freight' && r.origin === 'Pune plant'),
);
const empty = postPaymentPack('KES', '2026-09', { ships: packShips, invoices: packInvoices, cards: new Map(), taken: new Set() });
ok('a month with nothing paid in full packs empty, still labelled', empty.pack.lines.length === 0 && empty.pack.rates.length === 0 && empty.rows.length === 0 && eq(empty.pack.files, ['Paid invoices, 2026-09']));
const noCard = postPaymentPack('KES', '2026-10', { ships: packShips, invoices: [packInvoices[0]], cards: new Map(), taken: new Set() });
ok('without a card the lines still pack, with no rates', noCard.pack.lines.length === 2 && noCard.pack.rates.length === 0);

done();
