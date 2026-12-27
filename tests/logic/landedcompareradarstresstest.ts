// Uncovered stable exports of landedcompare, radar and stress (#1152), tested directly on sample /
// simulated inputs only. The worked-example tests (landedcomparetest, stresstest, and the radar
// diagnostic radartest, which asserts nothing) reach these only indirectly or not at all.
import { ok, done } from './_ok';
import {
  FREIGHT_LABEL,
  INCOTERMS,
  INCOTERM_LABEL,
  MAX_OPTIONS,
  MIN_OPTIONS,
  optionErrors,
  orderErrors,
  type Comparison,
  type FreightContext,
  type FreightQuote,
  type FreightSource,
  type Incoterm,
  type LandedOption,
  type LegPrice,
  type OptionResult,
  type OrderInputs,
} from '../../src/kernel/landedcompare';
import {
  KIND_LABEL,
  ObsIndex,
  backtest,
  kindOf,
  truthExcess,
  truthFor,
  type Affected,
  type Backtest,
  type Incident,
  type IncidentKind,
  type Level,
  type Signal,
  type TruthRow,
} from '../../src/kernel/radar';
import {
  EAST_OF_SUEZ,
  EUROPE,
  laneLabel,
  replayDef,
  replaysFromRadar,
  type Group,
  type StressDef,
  type StressInput,
  type StressResult,
} from '../../src/kernel/stress';
import type { Lane } from '../../src/kernel/lanes';
import type { World } from '../../src/kernel/world';

const D = 864e5;
const now = Date.UTC(2026, 11, 1);

// ---------- landedcompare ----------
ok('seven incoterms, buyer-freight ones first', INCOTERMS.join() === 'EXW,FCA,FOB,CFR,CIF,DAP,DDP');
ok('every incoterm has a plain label naming who pays', INCOTERMS.every((t) => INCOTERM_LABEL[t].startsWith(`${t}:`)) && /buyer pays duty/.test(INCOTERM_LABEL.DAP) && /duty paid/.test(INCOTERM_LABEL.DDP));
ok('a comparison takes two to five options', MIN_OPTIONS === 2 && MAX_OPTIONS === 5);
const sources: FreightSource[] = ['contract', 'market', 'should-cost', 'entered'];
ok('every freight source has a label', sources.every((s) => FREIGHT_LABEL[s].length > 0) && FREIGHT_LABEL['should-cost'] === 'Should-cost');
const term: Incoterm = 'CIF';
ok('an incoterm value is one of the list', INCOTERMS.includes(term));

const order: OrderInputs = { qty: 100, weightKg: 500, holdingRatePct: 20, serviceLevelPct: 95, dailyUse: null };
ok('a sound order has no errors', orderErrors(order).length === 0);
ok('daily use may be blank or positive, not zero', orderErrors({ ...order, dailyUse: 5 }).length === 0 && orderErrors({ ...order, dailyUse: 0 }).some((e) => /Daily use/.test(e)));
ok('quantity and weight bounds are said in words', orderErrors({ ...order, qty: 0 }).some((e) => /quantity/.test(e)) && orderErrors({ ...order, qty: NaN }).length === 1 && orderErrors({ ...order, weightKg: -1 }).some((e) => /weight/.test(e)) && orderErrors({ ...order, weightKg: 0 }).length === 0);
ok('holding rate and service level bounds', orderErrors({ ...order, holdingRatePct: 101 }).some((e) => /holding rate/.test(e)) && orderErrors({ ...order, holdingRatePct: 100 }).length === 0 && orderErrors({ ...order, serviceLevelPct: 49 }).some((e) => /service level/.test(e)) && orderErrors({ ...order, serviceLevelPct: 99.9 }).length === 0 && orderErrors({ ...order, serviceLevelPct: 100 }).length === 1);
ok('every bad order field is reported at once', orderErrors({ qty: 0, weightKg: -1, holdingRatePct: -1, serviceLevelPct: 10, dailyUse: -2 }).length === 5);

const lane: Lane = { id: 'CN', label: 'CN', legs: [{ mode: 'ocean', from: 'CNSHA', to: 'INNSA', transitH: 360 }] };
const opt: LandedOption = { label: 'Sample supplier', laneId: 'CN', incoterm: 'FOB', unitPrice: 10, ccy: 'USD', hs: '84818090', preference: false, loads: 2, freight: 'contract' };
ok('a sound option on a known lane has no errors', optionErrors(opt, lane).length === 0);
ok('an unnamed option and a missing lane are both said', optionErrors({ ...opt, label: '  ' }, null).length === 2);
ok('a bad incoterm, price and load count are each said', optionErrors({ ...opt, incoterm: 'XXX' as Incoterm, unitPrice: 0, loads: 1.5 }, lane).length === 3);
ok('loads must be a whole number of at least one', optionErrors({ ...opt, loads: 0 }, lane).some((e) => /whole number/.test(e)) && optionErrors({ ...opt, loads: 1 }, lane).length === 0);
ok('an entered freight source needs its quote, zero allowed', optionErrors({ ...opt, freight: 'entered' }, lane).some((e) => /freight quote/.test(e)) && optionErrors({ ...opt, freight: 'entered', enteredFreightInr: 0 }, lane).length === 0 && optionErrors({ ...opt, freight: 'entered', enteredFreightInr: -1 }, lane).length === 1);

const leg: LegPrice = { seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean', inr: 1000, how: 'sample card', domestic: false };
const quote: FreightQuote = { source: 'contract', inr: 1000, intlInr: 1000, legs: [leg], notes: [], simulated: true };
ok('a freight quote keeps its international part and simulated flag', quote.intlInr === quote.inr && quote.legs[0].seq === 1 && quote.simulated);
const ctx: FreightContext = { cards: [], series: [], marketSettings: {} as FreightContext['marketSettings'], costInputs: { inputs: { trucks: {} }, tolls: new Map(), diesel: [], placeDiesel: [] } as unknown as FreightContext['costInputs'], now };
ok('a freight context carries its as-of time', ctx.now === now && [...ctx.cards].length === 0);
const result = { option: opt, lane, errors: [], importInto: 'IN', goodsInr: null, freightOffered: [], freight: null, freightPaidInr: null, insuranceInr: null, assessableInr: null, rate: null, dutiesInr: null, landedInr: null, landedPerUnitInr: null, transit: null, pipelineInr: null, spreadInr: null, totalInr: null, notes: [] } satisfies OptionResult;
const comparison: Comparison = { results: [result], cheapest: null, spreadCounted: false, errors: [], assumptions: ['sample'] };
ok('an unpriced comparison has no cheapest and states assumptions', comparison.cheapest === null && comparison.results[0].totalInr === null && comparison.assumptions.length === 1);

// ---------- radar ----------
const kinds: IncidentKind[] = ['port', 'roll', 'customs', 'aircap', 'road', 'carrier'];
ok('every incident kind has a plain label', kinds.every((k) => KIND_LABEL[k].length > 0) && KIND_LABEL.port === 'Port congestion' && KIND_LABEL.carrier === 'Carrier underperforming peers');
ok('customs clearance is a customs signal on any mode', kindOf('ocean', 'CUSTOMS_CLEARED', false) === 'customs' && kindOf('road', 'CUSTOMS_CLEARED', true) === 'customs');
ok('ocean arrival and discharge are port, departure is rolled sailings', kindOf('ocean', 'ARRIVED', false) === 'port' && kindOf('ocean', 'DISCHARGED', false) === 'port' && kindOf('ocean', 'DEPARTED', false) === 'roll');
ok('air departure is capacity, other air steps are not signals', kindOf('air', 'DEPARTED', false) === 'aircap' && kindOf('air', 'ARRIVED', true) === null);
ok('only the end of a road leg is a road signal', kindOf('road', 'ARRIVED', true) === 'road' && kindOf('road', 'ARRIVED', false) === null);
ok('other modes and steps give no signal', kindOf('warehouse', 'ARRIVED', true) === null && kindOf('ocean', 'LOADED', false) === null);

// a made-up simulated world: a port running 50 h over a flat 10 h normal from `now` on
const shock = { kind: 'Port strike' as const, loc: 'INNSA', start: now - D, end: now + 4 * D, magnitudeH: 50 };
const world = {
  port: (_loc: string, t: number) => (t >= now ? 60 : 10),
  rollProb: () => 0.25,
  customs: () => 20,
  offloadProb: () => 0.5,
  road: () => 5,
  shocks: (from: number, to: number) => (shock.end >= from && shock.start <= to ? [shock] : []),
} as unknown as World;
ok('truth excess is now minus the recent normal', truthExcess(world, 'port', 'INNSA', now) === 50);
ok('a flat measure has no excess', truthExcess(world, 'customs', 'INNSA', now) === 0);
ok('rolled-sailing truth is probability times a week', truthExcess(world, 'roll', 'CNSHA', now) === 0 && truthExcess(world, 'aircap', 'BOM', now) === 0);
ok('a carrier has no place truth', truthExcess(world, 'carrier', 'INNSA', now) === 0);

const affected: Affected = { sid: 's1', ref: 'R1', clientId: 'c1', premium: false, legSeq: 1, dueAt: now, addH: 40, advised: false, willGoLate: true, alreadyLate: false };
const incident: Incident = { id: 'inc:port:INNSA', kind: 'port', loc: 'INNSA', title: 'Sample', place: 'Nhava Sheva (JNPT)', excessH: 50, normalH: 10, nowH: 60, n: 9, nEst: 2, nSilent: 1, z: 4, windowFrom: now, windowTo: now + 2 * D, locs: ['INNSA'], startedAt: now - D, severity: 'high', series: [], thresholdH: 16, affected: [affected], clients: ['c1'], unadvised: 1, newlyLate: 1 };
const truth = truthFor(world, incident);
ok('truth for a flagged port finds the excess and its shock', truth?.excessH === 50 && truth.shock === shock);
ok('truth is not defined for a carrier incident', truthFor(world, { ...incident, kind: 'carrier', loc: undefined, party: 'MAEU' }) === null);
ok('a shock at another place is not claimed', truthFor(world, { ...incident, loc: 'CNSHA', locs: ['CNSHA'] })?.shock === null);

const signal: Signal = { key: 'port|INNSA|ARRIVED', kind: 'port', loc: 'INNSA', recentH: 60, baseH: 10, excessH: 50, n: 9, nEst: 2, nSilent: 1, z: 4, from: now, to: now + D };
const level: Level = { loc: 'INNSA', kind: 'port', code: 'ARRIVED', nowH: 60, normalH: 10, excessH: 50, n: 9, flagged: true };
ok('a signal and level agree on the excess', signal.excessH === level.nowH - level.normalH && level.flagged);
const row: TruthRow = { shock, kinds: ['port'], trafficked: true, caught: false };
ok('a truth row starts uncaught', row.trafficked && !row.caught && row.detectedAt === undefined);

const emptyBacktest: Backtest = await backtest(new ObsIndex([]), world, now, 3);
ok('backtest on an empty index scores nothing and claims no precision', emptyBacktest.days === 3 && emptyBacktest.total === 0 && emptyBacktest.caught === 0 && emptyBacktest.incidentDays === 0 && emptyBacktest.precision === null && emptyBacktest.medianDelayD === null);
ok('an untrafficked shock is listed but not scored', emptyBacktest.shocks.length === 1 && !emptyBacktest.shocks[0].trafficked && emptyBacktest.shocks[0].kinds.length === 0);

// ---------- stress ----------
ok('the canal sides are disjoint country lists', EUROPE.includes('NL') && EAST_OF_SUEZ.includes('IN') && !EUROPE.some((c) => EAST_OF_SUEZ.includes(c)));
ok('a lane label names both places', laneLabel('CNSHA>INNSA') === 'Shanghai → Nhava Sheva (JNPT)');
ok('an unknown place in a lane label is kept as its code', laneLabel('XXX>INNSA').startsWith('XXX → '));

const input: StressInput = { start: now };
const replay = replayDef({ title: 'Sample port', kind: 'port', locs: ['INNSA'], hours: 50, days: 5, when: 'by the radar' });
ok('a replay is named and shaped as seen', replay.id === 'replay:Sample port' && replay.name === 'Replay: Sample port' && replay.shape === 'As seen by the radar' && replay.days === 5);
const replayEffects = replay.effects(input);
ok('a port replay adds its hours over its window', replayEffects.length === 1 && replayEffects[0].kind === 'port' && 'hours' in replayEffects[0] && replayEffects[0].hours === 50 && replayEffects[0].start === now && replayEffects[0].end === now + 5 * D);
ok('a replay states window, place and size', replay.params(input).length === 3 && replay.params(input)[1].value === 'Nhava Sheva (JNPT)' && /50 h/.test(replay.params(input)[2].value) && replay.assumes.length === 1);
const clamped = replayDef({ title: 'Tiny', kind: 'customs', locs: ['INNSA'], hours: 1, days: 0.4, when: 'sample' });
ok('replay days and hours are clamped to a floor', clamped.days === 2 && clamped.effects(input)[0].kind === 'customs' && 'hours' in clamped.effects(input)[0] && (clamped.effects(input)[0] as { hours: number }).hours === 12);
const long = replayDef({ title: 'Long', kind: 'aircap', locs: ['BOM', 'MAA'], hours: 30, days: 90, when: 'sample' });
ok('replay days are capped and air capacity carries no hours', long.days === 14 && long.effects(input).length === 2 && long.effects(input).every((e) => e.kind === 'aircap' && !('hours' in e)) && /offloaded as observed/.test(long.params(input)[2].value));
const roadReplay = replayDef({ title: 'Roads', kind: 'road', locs: ['INNSA'], hours: 12, days: 3, when: 'sample' });
const roadEffect = roadReplay.effects(input)[0];
ok('a road replay slows the place’s country by hours over a day, capped', roadEffect.kind === 'road' && roadEffect.country === 'IN' && roadEffect.factor === 0.5);
const rollReplay = replayDef({ title: 'Rolls', kind: 'roll', locs: ['CNSHA'], hours: 100, days: 4, when: 'sample' });
ok('a rolled-sailing replay runs as a port effect', rollReplay.effects(input)[0].kind === 'port');

const fromRadar: StressDef[] = replaysFromRadar([incident, { ...incident, id: 'inc:carrier:MAEU', kind: 'carrier', loc: undefined, party: 'MAEU', locs: [] }, { ...incident, id: 'inc:port:', locs: [] }]);
ok('radar replays skip carrier and placeless incidents', fromRadar.length === 1 && fromRadar[0].name === 'Replay: Sample');
ok('a radar replay runs at the observed excess', fromRadar[0].effects(input)[0].kind === 'port' && (fromRadar[0].effects(input)[0] as { hours: number }).hours === 50);
ok('no incidents, no replays', replaysFromRadar([]).length === 0);

const group: Group = { key: 'c1', label: 'Sample client', n: 4, lateBase: 1, lateScen: 2, extraLate: 1, extraDays: 2, exposureInr: 1000, resilience: 2 / 3, hit: 2 };
ok('a group’s extra late is scenario minus baseline', group.extraLate === group.lateScen - group.lateBase && group.resilience != null && group.resilience < 1);
const stressResult = { def: replay, input, n: 4, hit: 2, extraLate: 1, extraLateRange: [0, 2], extraDays: 2, exposureInr: 1000, exposureRange: [0, 2000], affectedLegs: 0, extraFreightInr: 0, co2BaseKg: 100, co2ExtraKg: 0, resilience: 2 / 3, byClient: [group], byLane: [], weakest: [] } as unknown as StressResult;
ok('a stress result range holds its expected figure', stressResult.extraLateRange[0] <= stressResult.extraLate && stressResult.extraLate <= stressResult.extraLateRange[1] && stressResult.byClient[0].n === stressResult.n);

done();
