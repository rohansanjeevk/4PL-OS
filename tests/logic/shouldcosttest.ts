// Should-cost estimate per lane and truck (#407): the cost build-up for a sandbox lane and a 32 ft truck, the stated
// defaults and an admin's change to them, tolls per lane and truck (typed in or from a sheet), the diesel price shared
// with the fuel clauses (#387), and a missing input listed rather than guessed.
import { ok, done } from './_ok';
import { DEFAULT_INPUTS, DEFAULT_TRUCK, aprilBefore, dieselForTrip, gapToRate, inputErrors, legKm, projectCostInputs, sampleTollRows, shouldCost, truckFromText, type ShouldCostInputs } from '../../src/kernel/shouldcost';
import { fuelSurcharge, projectDiesel, weekStart } from '../../src/kernel/surcharges';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { allows } from '../../src/kernel/roles';
import { sources } from '../../src/kernel/sources';
import { SOURCE_MAP } from '../../src/kernel/sourcemap';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { laneById } from '../../src/kernel/lanes';
import { readDiesel, readTolls } from '../../src/kernel/sheetreads';

const H = 36e5;
const D = 864e5;
const IST = 5.5 * H;
const now = Date.UTC(2026, 11, 17, 6, 30); // Thursday 17 Dec 2026, 12:00 in India
const mon = Date.UTC(2026, 11, 14) - IST;
let n = 1;
const E = (x: any) => ({ id: 'e' + n, aggregateId: '_t', shipmentId: '_t', occurredAt: n, recordedAt: n++, source: 'manual', actor: 'admin', ...x }) as any;
const near = (a: number, b: number, tol = 1) => Math.abs(a - b) <= tol;

// ---- defaults ----
ok('the stated defaults pass their own checks', inputErrors(DEFAULT_INPUTS).length === 0, inputErrors(DEFAULT_INPUTS).join(' '));
ok('an input out of range is refused, in words', inputErrors({ ...DEFAULT_INPUTS, marginPct: 80 }).some((e) => /margin/i.test(e)) && inputErrors({ ...DEFAULT_INPUTS, trucks: { ...DEFAULT_INPUTS.trucks, [DEFAULT_TRUCK]: { ...DEFAULT_INPUTS.trucks[DEFAULT_TRUCK], kmPerL: 0 } } }).length === 1);
ok('inputs and tolls are set by admins only', allows('admin', 'SHOULD_COST_SET') && !allows('contributor', 'SHOULD_COST_SET') && allows('admin', 'TOLLS_SET') && !allows('contributor', 'TOLLS_SET'));
ok('the inputs arrive through a seam in sources.ts, with no outside feed', typeof (await sources.costInputs.load()).read === 'function' && SOURCE_MAP.some((r) => /tolls/i.test(r.area) && r.kind === 'manual'));
ok('the estimate has one definition in metrics.ts', !!OTHER_DEFINITIONS.shouldCost && /never added/.test(OTHER_DEFINITIONS.shouldCost.definition));

// ---- a sandbox lane and a 32 ft truck ----
const lane = laneById('DOM_FTL_N')!; // Domestic FTL west→north, a sandbox lane: Bhiwandi DC to Gurgaon by road
const leg = { from: lane.legs[0].from, to: lane.legs[0].to };
ok('the sandbox lane runs Bhiwandi to Gurgaon by road', lane.legs.length === 1 && lane.legs[0].mode === 'road' && leg.from === 'BHW' && leg.to === 'GGN');
const km = legKm(leg, DEFAULT_INPUTS.roadFactor)!;
ok('distance is straight-line × the road factor', km > 1200 && km < 1600, `${Math.round(km)} km`);
const toll = { from: 'BHW', to: 'GGN', truck: '32 ft MXL (15 t)', inrPerTrip: 9200, plazas: 18, checkedAt: Date.UTC(2026, 4, 2) };
const base = [E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 90 }], source: 'Typed in' }), E({ type: 'TOLLS_SET', tolls: [toll], via: 'Typed in' })];
const st = projectCostInputs(base);
const e = shouldCost([leg], '32 ft MXL (15 t)', now, st);
const T = DEFAULT_INPUTS.trucks['32 ft MXL (15 t)'];
const line = (k: string) => e.lines.find((l) => l.key === k)?.inr ?? NaN;
ok('nothing is missing once diesel and tolls are entered', e.missing.length === 0 && e.total != null, e.missing.join('; '));
ok('fuel is distance ÷ km per litre × the diesel price', near(line('fuel'), (km / T.kmPerL) * 90));
ok('tolls are the entered toll for the lane and truck', line('tolls') === 9200 && /18 plazas/.test(e.lines.find((l) => l.key === 'tolls')!.how));
const days = Math.ceil(km / 400) + 1;
ok('driver cost is days on the road × wage and allowance', e.days === days && line('driver') === days * (T.wagePerDay + T.allowancePerDay));
ok('maintenance and tyres are a cost per km', near(line('wear'), km * (T.maintPerKm + T.tyresPerKm)));
const running = line('fuel') + line('tolls') + line('driver') + line('wear');
ok('the empty return is a share of the running cost', near(line('empty'), running * 0.35, 2));
ok('the margin is on the running cost and the empty return', near(line('margin'), (running + line('empty')) * 0.1, 2));
ok('the total is the sum of the lines', e.total === e.lines.reduce((a, l) => a + l.inr, 0));
ok('the estimate lists every input and assumption', e.assumptions.some((a) => /× 1\.3|routed on main roads/.test(a)) && e.assumptions.some((a) => /₹90\/L/.test(a)) && e.assumptions.some((a) => /4\.5 km\/L/.test(a)) && e.assumptions.some((a) => /not in the estimate/.test(a)));
ok('the main driver of the estimate is named', e.driver?.label === 'Fuel' && e.driver.share > 0.3 && e.driver.share < 0.6, JSON.stringify(e.driver));
const g = gapToRate(e, e.total! * 1.12)!;
ok('the gap to the contracted rate says how far and why', near(g.pct, 0.12, 0.001) && /12% above the estimate; fuel is \d+% of the estimate/.test(g.text), g.text);
ok('a rate below the estimate reads as below', /below/.test(gapToRate(e, e.total! * 0.8)!.text));

// ---- any truck ----
const any = shouldCost([leg], '*', now, st);
ok('a rate for any truck is estimated for a 32 ft truck, and says so', any.truck === '32 ft MXL (15 t)' && any.total === e.total && any.assumptions.some((a) => /any truck/.test(a)));

// ---- missing inputs ----
const noToll = shouldCost([leg], '20 ft SXL (7 t)', now, st);
ok('a lane without tolls for the truck lists them as missing and has no total', noToll.total == null && noToll.missing.some((m) => /tolls/.test(m)) && noToll.partial > 0 && !noToll.lines.some((l) => l.key === 'tolls'));
ok('no gap is worked out without a total', gapToRate(noToll, 50000) === null);
const noDiesel = shouldCost([leg], '32 ft MXL (15 t)', now + 60 * D, st);
ok('a diesel price older than the limit is not used', noDiesel.total == null && noDiesel.missing.some((m) => /diesel/.test(m)));
const unknown = shouldCost([{ from: 'NOWHERE', to: 'GGN' }], '32 ft MXL (15 t)', now, st);
ok('a place with no position is listed, not guessed', unknown.total == null && unknown.km == null && unknown.missing.some((m) => /distance/.test(m)));
ok('a lane with no road legs has nothing to estimate', shouldCost([], '32 ft MXL (15 t)', now, st).total == null);

// ---- the diesel price is the fuel clauses' price ----
const up = projectCostInputs([...base, E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 96 }], source: 'Typed in' })]);
const e2 = shouldCost([leg], '32 ft MXL (15 t)', now, up);
const clause = { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 };
const surchargeBefore = fuelSurcharge(clause, projectDiesel(base).get(mon)!.inrPerL, 100000).amount;
const surchargeAfter = fuelSurcharge(clause, up.diesel.get(mon)!.inrPerL, 100000).amount;
ok('changing the diesel price moves both the estimate and the fuel surcharge', e2.total! > e.total! && surchargeAfter > surchargeBefore && near(e2.lines[0].inr, (km / T.kmPerL) * 96));
ok('the estimate reads the same diesel map as the fuel clauses', up.diesel.get(mon)?.inrPerL === projectDiesel([...base, E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 96 }], source: 'x' })]).get(mon)?.inrPerL);
ok('last week’s price serves this week while within the limit', dieselForTrip(projectCostInputs([E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon - 7 * D, inrPerL: 91 }], source: 'x' })]), 'BHW', now, 28)?.inrPerL === 91);

// ---- a place's own diesel price ----
const placed = [...base, E({ type: 'DIESEL_PRICE_SET', prices: [{ weekStart: mon, inrPerL: 94, place: 'BHW' }], source: 'Typed in' })];
const sp = projectCostInputs(placed);
ok('a place’s own price is used for trips starting there', shouldCost([leg], '32 ft MXL (15 t)', now, sp).assumptions.some((a) => /₹94\/L, the price entered for Bhiwandi/.test(a)));
ok('a place’s own price does not change the fuel clauses’ price', projectDiesel(placed).get(mon)?.inrPerL === 90);
ok('elsewhere the weekly price stands', shouldCost([{ from: 'GGN', to: 'BHW' }], '32 ft MXL (15 t)', now, sp).assumptions.some((a) => /₹90\/L, the weekly price/.test(a)));

// ---- an admin's inputs ----
const mine: ShouldCostInputs = { ...DEFAULT_INPUTS, marginPct: 0, emptyReturnPct: 0 };
const si = projectCostInputs([...base, E({ type: 'SHOULD_COST_SET', inputs: mine }), E({ type: 'SHOULD_COST_SET', inputs: { ...mine, roadFactor: 9 } })]);
ok('an admin’s inputs replace the defaults; invalid ones are ignored', si.inputs.marginPct === 0 && si.inputs.roadFactor === 1.3 && si.setBy === 'admin');
const e3 = shouldCost([leg], '32 ft MXL (15 t)', now, si);
ok('with no margin or empty return the estimate is the running cost', e3.total === e3.lines.filter((l) => l.key !== 'empty' && l.key !== 'margin').reduce((a, l) => a + l.inr, 0));

// ---- tolls: direction, age, sheet ----
ok('a toll for the other direction is used, and said', shouldCost([{ from: 'GGN', to: 'BHW' }], '32 ft MXL (15 t)', now, st).assumptions.some((a) => /other direction/.test(a)));
ok('the yearly revision is on 1 April', aprilBefore(now) === Date.UTC(2026, 3, 1) - IST && aprilBefore(Date.UTC(2026, 1, 1)) === Date.UTC(2025, 3, 1) - IST);
const old = projectCostInputs([base[0], E({ type: 'TOLLS_SET', tolls: [{ ...toll, checkedAt: Date.UTC(2026, 0, 10) }], via: 'x' })]);
ok('a toll checked before the last revision is flagged as possibly out of date', shouldCost([leg], '32 ft MXL (15 t)', now, old).assumptions.some((a) => /may be out of date/.test(a)));
ok('a bad toll is not projected', projectCostInputs([E({ type: 'TOLLS_SET', tolls: [{ ...toll, truck: 'Bus' }, { ...toll, inrPerTrip: -1 }], via: 'x' })]).tolls.size === 0);
ok('truck names from a sheet are understood', truckFromText('32ft') === '32 ft MXL (15 t)' && truckFromText('Tata 407') === 'Tata 407 (2.5 t)' && truckFromText('20 FT SXL') === '20 ft SXL (7 t)' && truckFromText('bus') === undefined);
const rows = [['From', 'To', 'Truck', 'Toll ₹ a trip', 'Plazas', 'Checked on'], ['BHW', 'GGN', '32 ft', '9,200', '18', '2026-05-02'], ['Bhiwandi DC', 'GGN', '32 ft MXL', '9300', '18', '2026-05-02'], ['BHW', 'Atlantis', '32 ft', '100', '', '2026-05-02'], ['BHW', 'GGN', 'Tata 407', '', '', '2026-05-02']];
const tr = readTolls(rows, guessMapping(toRecords(rows).headers, 'tolls'));
ok('tolls import from a sheet, with each problem on its row', tr.tolls.length === 1 && tr.tolls[0].inrPerTrip === 9200 && tr.tolls[0].plazas === 18 && tr.errors.length === 3 && tr.errors.some((x) => x.row === 3 && /second toll/.test(x.msg)), JSON.stringify(tr.errors));
const sample = sampleTollRows([leg], now, 3);
const sr = readTolls(sample, guessMapping(toRecords(sample).headers, 'tolls'));
ok('the sample toll sheet reads back cleanly', sr.errors.length === 0 && sr.tolls.length === 3);
const inferredRows = [rows[0], ['BHW', 'GGN', '32 ft', '9200', '18', '02-05-2026'], ['BHW', 'GGN', 'Tata 407', '1000', '2', '13-05-2026']];
const inferred = readTolls(inferredRows, guessMapping(toRecords(inferredRows).headers, 'tolls'));
ok('one day above 12 settles the toll date column', inferred.errors.length === 0 && inferred.tolls.length === 2 && new Date(inferred.tolls[0].checkedAt + 5.5 * 3600e3).toISOString().startsWith('2026-05-02'));

// ---- diesel sheet with places ----
const drows = [['Week', 'Diesel ₹ per litre', 'Place'], ['14-12-2026', '90', ''], ['14-12-2026', '93.5', 'Bhiwandi DC'], ['15-12-2026', '93.6', 'BHW'], ['14-12-2026', '90', 'Atlantis']];
const dr = readDiesel(drows, guessMapping(toRecords(drows).headers, 'diesel'));
ok('a diesel sheet may give a place’s own price beside the weekly one', dr.prices.length === 2 && dr.prices.some((p) => p.place === 'BHW' && p.inrPerL === 93.5) && dr.prices.some((p) => !p.place && p.weekStart === weekStart(mon)) && dr.errors.length === 2, JSON.stringify(dr));

done();
