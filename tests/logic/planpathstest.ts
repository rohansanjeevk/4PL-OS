// A plan's options as paths (#1080): the total with its range, moving an assumption, and where the answer changes.
import { ok, done } from './_ok';
import { AS_PRICED, cheapestPath, flips, LIMITS, mainPaths, pathView } from '../../src/kernel/planpaths';
import type { FrontierPoint } from '../../src/kernel/frontier';

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const pt = (ids: string[], cost: number, exp: number[], late: number[], more = {}): FrontierPoint => ({ ids, cost, budget: cost, exposure: mean(exp), late: mean(late), net: 0, within: true, chosen: false, onFrontier: true, runs: { cost: exp, late }, ...more });
const ten = (v: number) => Array.from({ length: 10 }, (_, i) => v * (0.55 + i * 0.1));
const none = pt([], 0, ten(100000), [4, 4, 4, 4, 4, 4, 4, 4, 4, 4]);
const plan = pt(['a'], 30000, ten(40000), [2, 2, 2, 2, 2, 2, 2, 2, 2, 2], { chosen: true });
const more = pt(['a', 'b'], 60000, ten(20000), [1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
const over = pt(['a', 'b', 'c'], 90000, ten(1000), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { within: false });
const pts = [none, plan, more, over];
const near = (a: number, b: number) => Math.abs(a - b) < 1;

const v = pathView(plan, none, 8, AS_PRICED);
ok('the total is the moves plus the expected cost of lateness', near(v.mid, 70000));
ok('the range holds the mean, and the moves are certain within it', v.lo < v.mid && v.mid < v.hi && v.lo >= 30000);
ok('on time is the share of shipments not late', near(v.onTime * 100, 75) && v.lateLo === 2 && v.lateHi === 2);
ok('dearer lateness scales only the lateness', near(pathView(plan, none, 8, { ...AS_PRICED, late: 2 }).mid, 110000));
ok('dearer moves scale only the moves', near(pathView(plan, none, 8, { ...AS_PRICED, moves: 2 }).mid, 100000));
const fail = pathView(plan, none, 8, { ...AS_PRICED, works: 0 });
ok('moves that never come off: paid for, and nothing changes', near(fail.mid, 130000) && near(fail.late, 4) && near(fail.lo, 30000 + pathView(none, none, 8, AS_PRICED).lo));
const half = pathView(plan, none, 8, { ...AS_PRICED, works: 0.5 });
ok('half the time: the mean is half way and the range covers both', near(half.mid, 100000) && half.lo <= fail.lo && half.hi > v.hi);
ok('doing nothing does not depend on the moves', near(pathView(none, none, 8, { late: 1, moves: 3, works: 0 }).mid, 100000));

ok('the lowest total within the budget wins', cheapestPath(pts, AS_PRICED) === plan);
const fl = flips(pts, AS_PRICED, 'late');
ok('the answer changes where the totals cross', fl.length === 2 && near(fl[0].at * 1000, 500) && fl[0].below === none && fl[0].above === plan && near(fl[1].at * 1000, 1500) && fl[1].above === more, JSON.stringify(fl.map((f) => f.at)));
ok('each side of a change agrees with the winner there', (['late', 'moves', 'works'] as const).every((key) => flips(pts, AS_PRICED, key).every((f) => cheapestPath(pts, { ...AS_PRICED, [key]: f.at - 0.001 }) === f.below && cheapestPath(pts, { ...AS_PRICED, [key]: f.at + 0.001 }) === f.above && f.at > LIMITS[key].min && f.at < LIMITS[key].max)));
ok('a path over the budget is never the answer', !flips(pts, AS_PRICED, 'late').some((f) => f.above === over || f.below === over));
ok('the main paths keep nothing, the plan and the best at any price, each once', (() => { const m = mainPaths(pts); return m.length === 4 && m[0] === none && m.includes(plan) && m.includes(over); })());
ok('a point without its runs still has a total', near(pathView({ ...plan, runs: undefined }, { ...none, runs: undefined }, 8, AS_PRICED).mid, 70000));
done();
