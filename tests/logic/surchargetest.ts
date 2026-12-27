// Fuel surcharge and extra charges (#387): the fuel clause's steps against the week's diesel price, detention past
// free time from dock gate times, extras from the contract's catalogue, a charge with no contract basis flagged with
// what the card allows, diesel prices from a sheet, and approved carrier charges passed through to a client.
import { ok, done } from './_ok';
import { chargeFromText, matchInvoices, projectAudit, type Invoice, type RateCard } from '../../src/kernel/audit';
import { allowedText, dieselFor, fuelSurcharge, gatesFrom, passThroughLines, projectDiesel, sampleDieselRows, termsErrors, weekStart, type FuelClause } from '../../src/kernel/surcharges';
import { projectDocks, dayStart } from '../../src/kernel/docks';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { cleanTerms } from '../../src/kernel/clientcontract';
import { allows } from '../../src/kernel/roles';
import { readDiesel } from '../../src/kernel/sheetreads';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;
const now = Date.UTC(2026, 11, 17, 6, 30); // Thursday 17 Dec, 12:00 in India
let n = 1;
const E = (x: any) => ({ id: 'e' + n, aggregateId: '_t', shipmentId: '_t', occurredAt: n, recordedAt: n++, source: 'manual', actor: 'admin', ...x }) as any;

// ---- the week and the step ----
const mon = Date.UTC(2026, 11, 14) - IST; // Monday 14 Dec 00:00 in India
ok('a week starts on Monday at midnight India time', weekStart(now) === mon && weekStart(mon) === mon && weekStart(mon - 1) === mon - 7 * D);
const clause: FuelClause = { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 };
ok('at the base price there is no surcharge', fuelSurcharge(clause, 90, 100000).amount === 0);
ok('a whole step above the base adds one step', fuelSurcharge(clause, 91, 100000).steps === 1 && fuelSurcharge(clause, 91, 100000).amount === 500);
ok('part of a step counts for nothing', fuelSurcharge(clause, 92.9, 100000).steps === 2 && fuelSurcharge(clause, 92.9, 100000).amount === 1000);
ok('exactly on a step counts it, despite floating point', fuelSurcharge({ baseInrPerL: 89.6, stepInr: 0.7, pctPerStep: 1 }, 91.7, 1000).steps === 3);
ok('below the base there is no surcharge and no credit', fuelSurcharge(clause, 85, 100000).amount === 0);
ok('a clause or extra that makes no sense is refused', termsErrors({ fuel: { baseInrPerL: 0, stepInr: 1, pctPerStep: 1 } }).length === 1 && termsErrors({ extras: [{ code: 'TOLL', unit: 'hour', rate: 10, ccy: 'INR' }] }).length === 1 && termsErrors({ extras: [{ code: 'BASE', unit: 'shipment', rate: 10, ccy: 'INR' }] }).length === 1 && termsErrors({ fuel: clause, extras: [{ code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR', freeH: 4 }] }).length === 0);

// ---- diesel prices ----
const dp = projectDiesel([E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 92.5 }, { weekStart: mon + 3 * H, inrPerL: 99 }], source: 'hand' }), E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon - 7 * D, inrPerL: 91 }], source: 'sheet' })]);
ok('a price per week; an entry not on a week start is ignored', dp.size === 2 && dieselFor(dp, now)?.inrPerL === 92.5 && dieselFor(dp, mon - 2 * D)?.inrPerL === 91 && dieselFor(dp, mon + 7 * D) === undefined);
ok('diesel prices are set by admins only', allows('admin', 'DIESEL_PRICE_SET') && !allows('contributor', 'DIESEL_PRICE_SET'));
const sheet = [['Week of', 'Diesel price'], ['15-12-2026', '92.50'], ['10 Dec 2026', '₹91.10'], ['16-12-2026', '93'], ['someday', '90'], ['01-12-2026', '5000']];
const m = guessMapping(toRecords(sheet).headers, 'diesel');
const rd = readDiesel(sheet, m);
ok('diesel prices import from a sheet, any date standing for its week', m.week === 'Week of' && m.price === 'Diesel price' && rd.prices.length === 2 && rd.prices[1].weekStart === mon && rd.prices[1].inrPerL === 92.5 && rd.prices[0].inrPerL === 91.1, JSON.stringify(rd));
ok('a second row for a week, an unreadable date and a wild price are errors by row', rd.errors.length === 3 && rd.errors.some((e) => e.row === 4 && /second price/.test(e.msg)) && rd.errors.some((e) => e.row === 5) && rd.errors.some((e) => e.row === 6), JSON.stringify(rd.errors));
const sample = readDiesel(sampleDieselRows(now), guessMapping(toRecords(sampleDieselRows(now)).headers, 'diesel'));
ok('the sample sheet reads back clean, one price a week', sample.errors.length === 0 && sample.prices.length === 12 && sample.prices[11].weekStart === mon);

// ---- charge codes for the road extras ----
ok('road extras are read from invoice words', chargeFromText('Unloading charges') === 'UNLOADING' && chargeFromText('Loading charge') === 'LOADING' && chargeFromText('Toll / FASTag') === 'TOLL' && chargeFromText('Multi-point delivery') === 'STOP' && chargeFromText('Detention at consignee') === 'DETENTION' && chargeFromText('Line haul') === 'BASE');

// ---- one road shipment into a dock, through the audit ----
const day0 = dayStart('BHW', now);
const slot = day0 + 14 * H; // 14:00 at Bhiwandi
const pick = mon + 30 * H; // picked up Tuesday
const ship = (id: string, stops?: number): any => ({
  id,
  plan: { ref: id.toUpperCase(), refs: {}, clientId: 'KES', weightKg: 8000, origin: 'GGN', destination: 'BHW' },
  legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: stops ? { stops } : {}, milestones: [{ code: 'PICKED_UP', plannedAt: pick, act: pick }, { code: 'DELIVERED', plannedAt: slot, act: slot + 9 * H }] }],
  actualDelivery: slot + 9 * H,
  podUploaded: true,
  plannedEta: slot,
  predictedEta: slot,
});
const ships = new Map([['s1', ship('s1', 3)], ['s2', ship('s2')], ['s3', ship('s3')]]);
const card: RateCard = {
  id: 'rc:TCI:GGN:BHW',
  version: 2,
  partyId: 'TCI',
  from: 'GGN',
  to: 'BHW',
  mode: 'road',
  ccy: 'INR',
  basis: 'trip',
  base: { '*': 100000 },
  charges: [{ code: 'FUEL', amount: 4000, ccy: 'INR', per: 'shipment' }],
  fuel: clause,
  extras: [
    { code: 'DETENTION', unit: 'hour', rate: 500, ccy: 'INR', freeH: 4, note: 'after 4 hours at the consignee' },
    { code: 'STOP', unit: 'stop', rate: 2000, ccy: 'INR' },
    { code: 'TOLL', unit: 'shipment', rate: 3500, ccy: 'INR' },
  ],
  validFrom: now - 100 * D,
  validTo: now + 100 * D,
};
const inv = (id: string, sid: string, lines: [string, number][]): Invoice => ({ id, partyId: 'TCI', number: `TCI-${id}`, date: now, ccy: 'INR', lines: lines.map(([d, a], i) => ({ n: i + 1, code: chargeFromText(d), description: d, ref: sid.toUpperCase(), amount: a })), total: lines.reduce((a, [, x]) => a + x, 0) });
const evs = [
  E({ type: 'RATECARD_PUBLISHED', card }),
  E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 92.5 }], source: 'hand' }),
  E({ type: 'DOCK_SETUP_SET', sites: [{ site: 'BHW', docks: 2, slotMin: 60, openFrom: 6, openTo: 22, freeH: 2 }] }),
  E({ type: 'DOCK_BOOKED', appts: [{ id: 'a1', site: 'BHW', dock: 1, start: slot, sid: 's1' }, { id: 'a2', site: 'BHW', dock: 2, start: slot, sid: 's2' }, { id: 'a3', site: 'BHW', dock: 1, start: slot + H, sid: 's3' }] }),
  // s1: 6.5 h on site, 4 free → 3 started hours; s2: 3 h on site, inside free time; s3: arrived, not released
  E({ type: 'DOCK_GATE', rows: [{ apptId: 'a1', arrivedAt: slot, startedAt: slot + H, releasedAt: slot + 6.5 * H }, { apptId: 'a2', arrivedAt: slot, releasedAt: slot + 3 * H }, { apptId: 'a3', arrivedAt: slot + H }] }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('i1', 's1', [['Line haul', 100000], ['Fuel surcharge', 1000], ['Detention at consignee', 1500], ['Multi-point delivery', 4000], ['Toll', 3500], ['Unloading charges', 2500]]) }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('i2', 's2', [['Line haul', 100000], ['Fuel surcharge', 1600], ['Detention', 400], ['Multi-point delivery', 2000]]) }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('i3', 's3', [['Line haul', 100000], ['Detention', 1000]]) }),
];
const gates = gatesFrom(projectDocks(evs, ships, now));
ok('gate times per shipment come from the dock appointments', gates.get('s1')?.releasedAt === slot + 6.5 * H && gates.get('s3')?.releasedAt === undefined && gates.get('s1')?.siteFreeH === 2);
const p = projectAudit(evs, ships, new Map(), gates);
const r = matchInvoices(p);
const line = (id: string, code: string) => r.invoices.find((i) => i.id === id)!.matches.find((x) => x.code === code)!;

const fuel = line('i1', 'FUEL');
ok('the fuel surcharge is the clause on the week’s diesel price: 2 steps × 0.5% of ₹1,00,000 = ₹1,000', fuel.status === 'ok' && fuel.expected === 1000 && /2 whole steps/.test(fuel.why) && /14 Dec 2026/.test(fuel.why), fuel.why);
ok('the clause replaces the card’s flat fuel charge', !r.contractFor('s1', 1).expected.some((x) => x.code === 'FUEL' && x.amount === 4000));
const fuel2 = line('i2', 'FUEL');
ok('a fuel surcharge above the clause is over contract', fuel2.status === 'over' && fuel2.variance === 600);

const det = line('i1', 'DETENTION');
ok('detention past free time from gate times: 6.5 h on site, 4 h free → 3 h × ₹500', det.status === 'ok' && det.expected === 1500 && /6\.5 h/.test(det.why) && /gate/.test(det.why), det.why);
const det2 = line('i2', 'DETENTION');
ok('detention billed inside free time is over, even under the tolerance', det2.status === 'over' && det2.expected === 0 && det2.variance === 400, JSON.stringify(det2));
ok('detention with no release time needs evidence, not a flag', line('i3', 'DETENTION').status === 'no-evidence');
ok('an extra stop is charged after the first: 3 stops → 2 × ₹2,000', line('i1', 'STOP').status === 'ok' && line('i1', 'STOP').expected === 4000);
ok('an extra stop with no stop count needs evidence', line('i2', 'STOP').status === 'no-evidence');
ok('a toll in the catalogue matches', line('i1', 'TOLL').status === 'ok');

const un = line('i1', 'UNLOADING');
ok('an extra with no contract basis is flagged with what the card allows', un.status === 'unexpected' && un.variance === 2500 && /No contract basis/.test(un.why) && /rate card v2 allows/.test(un.why) && /detention per hour past free time \(4 h free\)/.test(un.why) && /toll/.test(un.why), un.why);
ok('the invoice with a charge out of contract goes to review', r.invoices.find((i) => i.id === 'i1')!.status === 'Review' && r.invoices.find((i) => i.id === 'i1')!.overbilled === 2500);
ok('what a card allows reads plainly', allowedText(card) === 'rate card v2 allows base freight, a fuel surcharge by its diesel clause, detention per hour past free time (4 h free), extra delivery stop per extra stop, toll per shipment');

// no diesel price for the week: the fuel line waits for evidence
const noDiesel = matchInvoices(projectAudit(evs.filter((e) => e.type !== 'DIESEL_PRICE_SET'), ships, new Map(), gates));
ok('with no diesel price for the week, a fuel charge needs evidence', noDiesel.invoices.find((i) => i.id === 'i1')!.matches.find((x) => x.code === 'FUEL')!.status === 'no-evidence');
// a card with no clause keeps its flat fuel charge
const plain = matchInvoices(projectAudit(evs.map((e) => (e.type === 'RATECARD_PUBLISHED' ? { ...e, card: { ...card, fuel: undefined, extras: undefined } } : e)), ships, new Map(), gates));
ok('a card with no clause keeps its flat fuel charge, and extras then have no basis', plain.contractFor('s1', 1).expected.some((x) => x.code === 'FUEL' && x.amount === 4000) && plain.invoices.find((i) => i.id === 'i1')!.matches.find((x) => x.code === 'TOLL')!.status === 'unexpected');

// ---- passing charges through to the client ----
ok('a client contract keeps the charges it passes through, and drops anything else', JSON.stringify(cleanTerms({ passThrough: ['FUEL', 'TOLL', 'BASE' as any, 'TAX' as any] }).passThrough) === '["FUEL","TOLL"]' && cleanTerms({ passThrough: [] }).passThrough === undefined);
const approved = matchInvoices(projectAudit([...evs, E({ type: 'INVOICE_LINE_OVERRIDE', invoiceId: 'i1', line: 6, reason: 'agreed by phone' }), E({ type: 'INVOICE_APPROVED', invoiceId: 'i1', amount: 112500 }), E({ type: 'INVOICE_APPROVED', invoiceId: 'i2', amount: 103000 })], ships, new Map(), gates));
const shipOf = (sid: string) => ships.get(sid);
const pass = passThroughLines(approved.invoices, 'KES', new Set(['FUEL', 'DETENTION', 'UNLOADING']), now + D, shipOf, new Map());
const amt = (id: string) => pass.find((l) => l.shipmentId === id)?.amountInr;
ok('approved charges that match the contract pass through at what the carrier billed', amt('s1:pass:FUEL') === 1000 && amt('s1:pass:DETENTION') === 1500 && amt('s1:pass:UNLOADING') === 2500, JSON.stringify(pass));
ok('a charge flagged over contract does not pass through', amt('s2:pass:FUEL') === undefined && amt('s2:pass:DETENTION') === undefined);
ok('a kind the contract does not pass is not billed', !pass.some((l) => l.shipmentId.endsWith(':TOLL')));
ok('the line names the charge and says nothing of cost or margin', pass.every((l) => /passed through under your contract/.test(l.how) && !/cost|margin|TCI-/i.test(l.how)));
ok('a charge already on a client invoice is not passed through again', passThroughLines(approved.invoices, 'KES', new Set(['FUEL']), now + D, shipOf, new Map([['s1:pass:FUEL', 'CI1']])).length === 0);
ok('nothing passes for a shipment delivered after the period, an unapproved invoice or another client', passThroughLines(approved.invoices, 'KES', new Set(['FUEL']), slot, shipOf, new Map()).length === 0 && passThroughLines(r.invoices, 'KES', new Set(['FUEL']), now + D, shipOf, new Map()).length === 0 && passThroughLines(approved.invoices, 'OTHER', new Set(['FUEL']), now + D, shipOf, new Map()).length === 0);

done();
