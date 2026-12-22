// What a self-written version would change, before a person approves it (#840): moves on freight in flight, warnings
// added and dropped, and which groups of deliveries gain or lose, said only when the paired range is clear of zero.
import { ok, done } from './_ok';
import { etaImpact, warnImpact, etaGroups, warnGroups, pairedGain, GROUP_MIN } from '../../src/kernel/evoimpact';
import type { EtaItem, RuleItem } from '../../src/kernel/evolve';
import type { Features } from '../../src/kernel/features';

const f = (o: Partial<Features> = {}) => ({ ref: 'R', mode: 'ocean', lane: 'L1', clientTier: 'standard', lateThresholdH: 24, ...o }) as Features;
const ships = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, f: f({ ref: id.toUpperCase() }) }));

// ---------- in flight ----------
const e = etaImpact(ships, [0, 30, 10, 20, null], [40, 10, 13, 26, 5]);
ok('a shipment without both predictions is not counted', e.n === 4);
ok('moves of 6 h or more are listed, biggest first', e.moved.map((x) => x.ref).join() === 'A,B,D', e.moved.map((x) => x.ref).join());
ok('crossing the late line is counted each way', e.turnLate === 2 && e.turnOnTime === 1 && e.moved[0].crosses === 'late' && e.moved[1].crosses === 'on time');
ok('a version that changes nothing moves nothing', etaImpact(ships, [1, 2, 3, 4, 5], [1, 2, 3, 4, 5]).moved.length === 0);
const w = warnImpact(ships, ['x', null, 'x', null, null], ['y', 'new', null, null, null]);
ok('warnings added, dropped and kept', w.both === 1 && w.added.length === 1 && w.added[0].ref === 'B' && w.dropped.length === 1 && w.dropped[0].ref === 'C' && w.n === 5);

// ---------- groups ----------
const eta = (n: number, o: Partial<Features>) => Array.from({ length: n }, (_, i) => ({ sid: `${o.lane}${i}`, ref: 'R', deliveredAt: i, f: f(o), target: 0 }) as EtaItem);
const items = [...eta(200, { mode: 'ocean', lane: 'SEA' }), ...eta(60, { mode: 'air', lane: 'AIR' }), ...eta(GROUP_MIN - 1, { mode: 'road', lane: 'ROAD' })];
const live = items.map((_, i) => 10 + (i % 5));
const cand = items.map((it, i) => live[i] + (it.f.mode === 'ocean' ? -3 : it.f.mode === 'air' ? 4 : -9) + ((i % 3) - 1));
const gs = etaGroups(items, live, cand);
const g = (key: string) => gs.find((x) => x.key === key)!;
ok('an overall win can hide a loss: the losing lane is named', g('AIR').verdict === 'loses' && g('AIR').gain < 0 && g('SEA').verdict === 'gains');
ok('losers come first', gs[0].verdict === 'loses');
ok('a small group says nothing, however big the difference', g('ROAD').verdict === 'few' && g('ROAD').lo === undefined);
ok('every delivery is counted once in each way of grouping', (['mode', 'lane', 'client tier'] as const).every((by) => gs.filter((x) => x.by === by).reduce((a, x) => a + x.n, 0) === items.length));
const same = etaGroups(items, live, live);
ok('the same version against itself is never better or worse', same.every((x) => x.verdict === 'unclear' || x.verdict === 'few'));
const noise = pairedGain(Array.from({ length: 100 }, (_, i) => (i % 2 ? 5 : -5.1)));
ok('noise around zero gives a range across zero', noise.lo < 0 && noise.hi > 0);
ok('the range is seeded: same figures, same answer', JSON.stringify(pairedGain([1, 2, 3, 4])) === JSON.stringify(pairedGain([1, 2, 3, 4])));

const rules = Array.from({ length: 80 }, (_, i) => ({ sid: `${i}`, ref: 'R', deliveredAt: i, late: i % 2 === 0, snaps: [{ t: 0, f: f() }] }) as RuleItem);
const right = rules.map((r) => (r.late ? 1 : null));
const rg = warnGroups(rules, rules.map(() => null), right)[0];
ok('a rule is judged on late and warned, or on time and not warned', rg.live === 0.5 && rg.cand === 1 && rg.verdict === 'gains');
done();
