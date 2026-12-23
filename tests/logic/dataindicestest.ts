// Lane rate and reliability indices (#517): simulated opted-in contributions only, publication
// thresholds, medians with ranges and counts, methodology/licence in downloads, and no team data out.
import { ok, done } from './_ok';
import {
  DATA_INDEX_LICENCE,
  DATA_INDEX_METHODOLOGY,
  buildDataIndices,
  dataIndexAccess,
  dataIndexApiResponse,
  dataIndicesCard,
  dataIndicesCsv,
  dataIndicesJson,
  sampleDataIndexContributions,
  sampleDataIndices,
  type DataIndexContribution,
} from '../../src/kernel/dataindices';

const row = (team: string, n: number, over: Partial<DataIndexContribution> = {}): DataIndexContribution => ({
  team,
  optedIn: true,
  simulated: true,
  mode: 'road',
  from: 'West and central India',
  to: 'North India',
  unit: 'trip: 32 ft MXL',
  week: '2026-W50',
  rateInr: 50_000 + n * 1_000,
  transitDays: 3 + n / 10,
  onTime: n % 5 !== 0,
  ...over,
});
const pool = (teams: number, perTeam: number) =>
  Array.from({ length: teams }, (_, t) => Array.from({ length: perTeam }, (_, n) => row(`team-${t}`, t * perTeam + n))).flat();

let indices = buildDataIndices(pool(5, 4));
ok('five teams and twenty observations publish one index', indices.length === 1 && indices[0].simulated === true);
ok('rate, transit and on-time figures carry medians, ranges and counts', !!indices[0].rateInr && !!indices[0].transitDays && !!indices[0].onTimePct && indices[0].rateInr.teams === 5 && indices[0].rateInr.observations === 20 && indices[0].rateInr.low <= indices[0].rateInr.value && indices[0].rateInr.value <= indices[0].rateInr.high);
ok('figures are rounded as the methodology states', indices[0].rateInr!.value === 60_000 && indices[0].transitDays!.value % 0.5 === 0 && Number.isInteger(indices[0].onTimePct!.value));
ok('four teams never publish, however many observations', buildDataIndices(pool(4, 20)).length === 0);
ok('nineteen observations never publish, however many teams', buildDataIndices(pool(19, 1)).length === 0);
const dominated = [...pool(5, 2), ...Array.from({ length: 11 }, (_, n) => row('team-0', 100 + n))];
ok('one team supplying over 40% keeps the figure back', buildDataIndices(dominated).length === 0);
ok('not opted in contributes nothing', buildDataIndices(pool(5, 4).map((r) => ({ ...r, optedIn: false }))).length === 0);
ok('anything not marked simulated is refused, never repaired', buildDataIndices(pool(5, 4).map((r) => ({ ...r, simulated: false as unknown as true }))).length === 0);
ok('malformed weeks and modes are refused', buildDataIndices(pool(5, 4).map((r) => ({ ...r, week: 'soon' }))).length === 0 && buildDataIndices(pool(5, 4).map((r) => ({ ...r, mode: 'rail' as never }))).length === 0);

// privacy: order and team labels cannot change a figure, and exports carry no grouping keys
const base = pool(8, 4);
const renamed = base.map((r, i) => ({ ...r, team: `renamed-${r.team}` })).reverse();
ok('the same contributions under other team labels give the same figure', JSON.stringify(buildDataIndices(base)) === JSON.stringify(buildDataIndices(renamed)));
const moved = base.map((r, i) => (i === 1 ? { ...r, rateInr: (r.rateInr ?? 0) + 100 } : r));
ok('a small move away from the middle and quarter points does not change the rounded rate figure', buildDataIndices(moved)[0].rateInr?.value === buildDataIndices(base)[0].rateInr?.value);

indices = sampleDataIndices(Date.UTC(2026, 11, 23));
ok('the sandbox sample publishes rate, transit and on-time indices across modes and weeks', indices.length >= 12 && new Set(indices.map((x) => x.mode)).size === 3 && new Set(indices.map((x) => x.week)).size === 3 && indices.every((x) => x.simulated && x.rateInr && x.transitDays && x.onTimePct));
ok('the deliberately thin sample lane is left out', !indices.some((x) => x.from === 'East India'));
ok('every sample contribution is simulated and opted in', sampleDataIndexContributions(Date.UTC(2026, 11, 23)).every((r) => r.simulated && r.optedIn));

const csv = dataIndicesCsv(indices);
const json = dataIndicesJson(indices);
const api = dataIndexApiResponse(indices);
ok('downloads say simulated first and carry methodology and licence', csv.startsWith('# SIMULATED DATA') && csv.includes('Methodology version') && csv.includes(DATA_INDEX_LICENCE) && json.includes('"simulated": true') && api.methodology.length === DATA_INDEX_METHODOLOGY.length && api.licence === DATA_INDEX_LICENCE);
ok('no team identifier or internal money field reaches a download', !csv.includes('simulated-team') && !json.includes('simulated-team') && !/(^|[,"'])margin([,"']|$)|costToServe|clientId|carrierId/.test(csv + json));
ok('contributors are told they would get live indices free; no key is issued here', dataIndexAccess(true).note.includes('free') && dataIndexAccess(false).licensed === false && dataIndexAccess(true).licensed === false);
const card = dataIndicesCard('12 simulated indices', false);
ok('the process card names the issue, route, track and simulated limit', card.issue === 517 && card.route === 'data' && card.academyTrack === 'admin' && /simulated/i.test(card.framework + card.what));

done();
