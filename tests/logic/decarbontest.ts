// Decarbonisation programme (#726): science-based target and pathway per client or team, levers on a
// marginal abatement cost curve, progress against the pathway — measured and estimated never added.
import { ok, done } from './_ok';
import {
  DECARBON_EVENT_FAMILY,
  TEAM_SCOPE,
  allowedAt,
  annualRatePct,
  checkScienceTarget,
  costCurve,
  decarbonCard,
  decarbonProgramme,
  exampleTarget,
  paceNote,
  pathwayYears,
  progress,
  projectDecarbon,
  splitEmissions,
  type ScienceTarget,
} from '../../src/kernel/decarbon';
import { applyFactors } from '../../src/kernel/carbonfactors';
import { legCo2 } from '../../src/kernel/carbon';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 6);
let n = 0;
const leg = (seq: number, party: string, mode: string, from: string, to: string, start: number, days: number) => ({
  seq,
  partyId: party,
  mode,
  from,
  to,
  details: {},
  milestones: [
    { code: 'A', plannedAt: start, act: start },
    { code: 'B', plannedAt: start + days * D, act: start + days * D },
  ],
});
const ship = (client: string, deliveredAt: number, legs: ReturnType<typeof leg>[], weightKg = 6000) =>
  ({ id: `S${++n}`, plan: { clientId: client, weightKg, ref: `R${n}` }, actualDelivery: deliveredAt, legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
const oceanEu = (client: string, at: number, trucker = 'DLV') => ship(client, at, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', at - 24 * D, 22), leg(2, trucker, 'road', 'NLRTM', 'DUS', at - 2 * D, 1)]);
const airEu = (client: string, at: number) => ship(client, at, [leg(1, 'LH', 'air', 'MAA', 'FRA', at - 3 * D, 1), leg(2, 'DLV', 'road', 'FRA', 'DUS', at - D, 0.5)]);
const india = (client: string, at: number, trucker: string, days: number) => ship(client, at, [leg(1, trucker, 'road', 'BHW', 'GGN', at - days * D, days)], 8000);

const ships: ShipmentState[] = [];
for (let i = 0; i < 10; i++) ships.push(airEu('AUR', now - (5 + i * 2) * D));
for (let i = 0; i < 4; i++) ships.push(oceanEu('AUR', now - (6 + i * 5) * D));
for (let i = 0; i < 6; i++) ships.push(india('AUR', now - (3 + i * 6) * D, 'TCI', 4));
for (let i = 0; i < 8; i++) ships.push(oceanEu('NWA', now - (4 + i * 4) * D, 'EUR'));
for (let i = 0; i < 4; i++) ships.push(india('NWA', now - (7 + i * 7) * D, 'VRL', 3));
const none = new Map();

// ---------- the target ----------
const target: ScienceTarget = { baseYear: 2025, targetYear: 2035, cutPct: 42, baseMeasuredTonnes: 100, baseEstimatedTonnes: 900 };
ok('a sound target passes', checkScienceTarget(target).length === 0);
ok('a target year before the base year is refused', checkScienceTarget({ ...target, targetYear: 2025 }).length > 0);
ok('a cut of 100% is refused', checkScienceTarget({ ...target, cutPct: 100 }).length > 0);
ok('an empty base year is refused', checkScienceTarget({ ...target, baseMeasuredTonnes: 0, baseEstimatedTonnes: 0 }).length > 0);
ok('negative base tonnes are refused', checkScienceTarget({ ...target, baseMeasuredTonnes: -1 }).length > 0);
ok('42% over ten years is the 4.2% a year pace', annualRatePct(target) === 4.2 && /At or faster/.test(paceNote(target)));
ok('a slower target says so, without claiming validation', /Slower/.test(paceNote({ ...target, cutPct: 20 })) && /not an SBTi validation/.test(paceNote(target)));

const years = pathwayYears(target);
ok('the pathway runs base year to target year', years.length === 11 && years[0].year === 2025 && years[10].year === 2035);
ok('each series falls by the cut, separately', years[0].measuredTonnes === 100 && years[10].measuredTonnes === 58 && years[0].estimatedTonnes === 900 && years[10].estimatedTonnes === 522);
ok('the pathway carries no combined total', years.every((y) => !('totalTonnes' in y) && !('tonnes' in y)));
ok('halfway along, each series is halfway to its goal', allowedAt(target, 'measured', Date.UTC(2030, 0, 1)) === 79 && allowedAt(target, 'estimated', Date.UTC(2030, 0, 1)) === 711);

// ---------- projection ----------
const ev = (x: object, at: number) => ({ id: `e${at}`, actor: 'u1', recordedAt: at, occurredAt: at, ...x }) as unknown as KernelEvent;
const state = projectDecarbon([
  ev({ type: 'DECARBON_TARGET_SET', scope: TEAM_SCOPE, target }, 1),
  ev({ type: 'DECARBON_TARGET_SET', scope: 'AUR', target: { ...target, cutPct: 0 } }, 2),
  ev({ type: 'DECARBON_LEVER_SET', scope: TEAM_SCOPE, lever: 'modeShift', chosen: true }, 3),
  ev({ type: 'DECARBON_LEVER_SET', scope: TEAM_SCOPE, lever: 'altFuels', chosen: true }, 4),
  ev({ type: 'DECARBON_LEVER_SET', scope: TEAM_SCOPE, lever: 'altFuels', chosen: false }, 5),
  ev({ type: 'DECARBON_LEVER_SET', scope: TEAM_SCOPE, lever: 'bogus', chosen: true }, 6),
]);
ok('the team target is projected, an invalid client target refused', state.targets.get(TEAM_SCOPE)?.cutPct === 42 && !state.targets.has('AUR'));
ok('chosen levers fold latest-wins and refuse unknown levers', [...(state.chosen.get(TEAM_SCOPE) ?? [])].join() === 'modeShift');
const removed = projectDecarbon([ev({ type: 'DECARBON_TARGET_SET', scope: TEAM_SCOPE, target }, 1), ev({ type: 'DECARBON_TARGET_SET', scope: TEAM_SCOPE, target: null }, 2)]);
ok('a null target removes it', !removed.targets.has(TEAM_SCOPE));
ok('setting a target is admin work, choosing a lever is contributor work', roleFor('DECARBON_TARGET_SET') === 'admin' && roleFor('DECARBON_LEVER_SET') === 'contributor');
ok('both events are terms family (proposal A)', DECARBON_EVENT_FAMILY.DECARBON_TARGET_SET === 'terms' && DECARBON_EVENT_FAMILY.DECARBON_LEVER_SET === 'terms');

// ---------- measured against estimated ----------
applyFactors([]);
const plain = splitEmissions(ships, 'AUR', now - 365 * D, now);
ok('with no sourced factor, nothing is measured', plain.measuredKg === 0 && plain.measuredLegs === 0 && plain.estimatedKg > 0 && plain.shipments === 20);
const team = splitEmissions(ships, TEAM_SCOPE, now - 365 * D, now);
ok('the team scope is the whole book', team.shipments === 32 && team.estimatedKg > plain.estimatedKg);

// a carrier figure for the India road carrier makes those legs measured; hub handling stays estimated
applyFactors([ev({ type: 'EMISSION_FACTOR_SET', row: { mode: 'road', partyId: 'TCI', source: 'carrier sheet', version: '1', month: '2026-11', grams: 80 } }, 1)]);
const sourced = splitEmissions(ships, 'AUR', now - 365 * D, now);
const tciKg = ships
  .filter((s) => s.plan.clientId === 'AUR')
  .reduce((a, s) => a + s.legs.filter((l) => l.partyId === 'TCI').reduce((b, l) => b + legCo2(s, l).transportKg, 0), 0);
ok('a carrier-figure leg is measured, at that figure', Math.abs(sourced.measuredKg - tciKg) <= 1 && sourced.measuredLegs === 6, `${sourced.measuredKg} vs ${tciKg}`);
ok('the rest stays estimated, apart', sourced.estimatedKg > 0 && sourced.estimatedLegs > 0);
applyFactors([]);

// ---------- progress ----------
const progTarget: ScienceTarget = { baseYear: 2025, targetYear: 2035, cutPct: 42, baseMeasuredTonnes: 0, baseEstimatedTonnes: Math.round(plain.estimatedKg / 1000) };
const p = progress(ships, 'AUR', progTarget, now);
ok('progress annualises the trailing year', Math.abs(p.estimated.tonnesPerYear - plain.estimatedKg / 1000) < 0.2 && p.shipmentsTrailingYear === 20);
ok('a series with no base has no pathway to judge', p.measured.onPath === null && p.measured.vsBasePct === null);
ok('running at the base-year rate is over a falling pathway', p.estimated.onPath === false && p.estimated.gapTonnes > 0);
const easy = progress(ships, 'AUR', { ...progTarget, baseEstimatedTonnes: progTarget.baseEstimatedTonnes * 3 }, now);
ok('well under the pathway reads on the pathway', easy.estimated.onPath === true && easy.estimated.vsBasePct! < -60);
ok('calendar years are shown apart, the running year part-year', p.years.length === 2 && p.years[1].year === 2026 && p.years[1].partial && p.years.every((y) => y.measuredTonnes === 0) && p.years[1].estimatedTonnes > 0);

// ---------- sandbox example ----------
const example = exampleTarget(ships, TEAM_SCOPE, now);
ok('the sandbox example is a 42% cut over ten years from last year', !!example && example.baseYear === 2025 && example.targetYear === 2035 && example.cutPct === 42 && /Simulated example/.test(example.note ?? ''));
ok('the example base is the trailing year, split apart', !!example && Math.abs(example.baseEstimatedTonnes - team.estimatedKg / 1000) < 0.2 && example.baseMeasuredTonnes === 0);
ok('too few shipments, no example', exampleTarget(ships.slice(0, 3), TEAM_SCOPE, now) === null);

// ---------- the cost curve and the programme ----------
const programme = decarbonProgramme({
  ships,
  scope: TEAM_SCOPE,
  clientIds: ['AUR', 'NWA'],
  now,
  cards: none,
  loads: none,
  target: example,
  example: true,
  chosen: new Set(['modeShift']),
});
ok('the sandbox target shows its pathway', programme.example && programme.pathway.length === 11 && programme.annualRatePct === 4.2);
const saving = programme.curve.filter((l) => l.tonnesPerYear.kg > 0);
ok('at least three levers save tonnes on the curve', saving.length >= 3, programme.curve.map((l) => `${l.id} ${l.tonnesPerYear.kg}`).join(', '));
ok('the curve has all six levers, alternative fuels and network included', programme.curve.length === 6 && programme.curve.some((l) => l.id === 'altFuels') && programme.curve.some((l) => l.id === 'network'));
ok('every lever states its assumption and carries a range', programme.curve.every((l) => l.assumption.length > 20 && l.tonnesPerYear.lo <= l.tonnesPerYear.kg && l.tonnesPerYear.kg <= l.tonnesPerYear.hi));
const priced = programme.curve.filter((l) => l.inrPerTonne != null);
ok('priced levers are cheapest first, unpriced last', priced.every((l, i) => i === 0 || priced[i - 1].inrPerTonne! <= l.inrPerTonne!) && programme.curve.slice(priced.length).every((l) => l.inrPerTonne == null));
ok('cost per tonne is cost over tonnes', priced.every((l) => Math.abs(l.inrPerTonne! - l.costInrPerYear! / l.tonnesPerYear.kg) <= 1));
ok('cumulative tonnes only grow, to the whole curve', programme.curve.every((l, i) => i === 0 || l.cumulativeTonnes >= programme.curve[i - 1].cumulativeTonnes));
const alt = programme.curve.find((l) => l.id === 'altFuels')!;
ok('alternative fuels carry their stated assumed cost per tonne', alt.inrPerTonne === 6000 && /planning assumption/i.test(alt.assumption));
ok('chosen tonnes are the chosen levers only', programme.chosenTonnesPerYear === programme.curve.find((l) => l.id === 'modeShift')!.tonnesPerYear.kg);
ok('the gap is set against the estimated series only', programme.estimatedGapTonnes != null && programme.progress!.measured.onPath === null);
const noChosen = decarbonProgramme({ ships, scope: TEAM_SCOPE, clientIds: ['AUR', 'NWA'], now, cards: none, loads: none, target: example, example: true });
ok('choosing a lever closes the estimated gap by its share of the pace', Math.abs(noChosen.estimatedGapTonnes! - programme.estimatedGapTonnes! - (programme.progress!.estimated.tonnesPerYear * programme.chosenTonnesPerYear) / programme.paceTonnesPerYear) < 0.2);
const clientProg = decarbonProgramme({ ships, scope: 'AUR', clientIds: ['AUR', 'NWA'], now, cards: none, loads: none, target: null });
ok('a client programme needs no target to price its levers', clientProg.target === null && clientProg.progress === null && clientProg.curve.filter((l) => l.tonnesPerYear.kg > 0).length >= 3);
ok('an empty book prices nothing and does not crash', costCurve([]).every((l) => l.tonnesPerYear.kg === 0 && l.inrPerTonne === null));

// ---------- card and definition ----------
const card = decarbonCard('Team target: cut 42% by 2035', false);
ok('the hub card names the process, framework, stages and track', card.issue === 726 && /SBTi/.test(card.framework) && card.stages.length >= 4 && card.academyTrack === 'analytics-planning' && card.route === 'analytics');
ok('the figure definition states measured and estimated are never added', /never added/.test(OTHER_DEFINITIONS.decarbonProgramme.definition) && /cost curve/.test(OTHER_DEFINITIONS.decarbonProgramme.definition));

done();
