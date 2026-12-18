// Earned autonomy (#247): a kind of move earns the right to be ordered alone from its approvals and its
// outcomes, both clear of the bars at the bottom of their ranges; a late outcome revokes it; money limits hold.
import { ok, done } from './_ok';
import { standings, earnedKinds, projectBars, DEFAULT_BARS, MIN_APPROVALS, MIN_OUTCOMES } from '../../src/kernel/autonomy';
import { withinLimits, DEFAULT_LIMITS } from '../../src/kernel/ops';
import { LEVER } from '../../src/kernel/mitigate';
import { wilson } from '../../src/kernel/metrics';

const acc = (kind: string, approved: number, n: number) => { const [lo, hi] = wilson(approved, n); return { kind, n, approved, rate: approved / n, lo, hi, reasons: [], held: false } as any; };
let t = 0;
const review = (moves: [string, string][]) => ({ planId: 'p' + t, at: ++t, by: 'x', review: { moves: moves.map(([kind, verdict], i) => ({ id: `${t}-${i}`, sid: 's', ref: 'r', lever: LEVER[kind as keyof typeof LEVER].label, verdict })) } }) as any;
const good = Array.from({ length: 12 }, () => review([['PRIORITY_CUSTOMS', 'on time']]));
const st = standings([acc('PRIORITY_CUSTOMS', 30, 30), acc('HOT_BOX', 10, 20), acc('EXPRESS_ROAD', 5, 5)], good);
const by = (k: string) => st.find((x) => x.kind === k)!;
ok('a kind approved unchanged and on time afterwards, both clear of their bars, has earned it', by('PRIORITY_CUSTOMS').earned && /both clear/.test(by('PRIORITY_CUSTOMS').why));
ok('approved only half the time: not earned, and it says why', !by('HOT_BOX').earned && /under the bar/.test(by('HOT_BOX').why));
ok('too few decisions: not yet', !by('EXPRESS_ROAD').earned && /Needs 8 decisions/.test(by('EXPRESS_ROAD').why) && MIN_APPROVALS === 8);
const thin = standings([acc('PRIORITY_CUSTOMS', 30, 30)], good.slice(0, 3));
ok('too few reviewed outcomes: not yet', !thin.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned && MIN_OUTCOMES === 5);
const bad = standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'late anyway']])]);
ok('a late outcome revokes it at once', !bad.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned && /Revoked/.test(bad.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.why));
const back = standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'late anyway']]), review([['PRIORITY_CUSTOMS', 'on time']])]);
ok('a later move on time earns it back', back.find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned);
ok('moves not carried out or still in flight are not outcomes', standings([acc('PRIORITY_CUSTOMS', 30, 30)], [...good, review([['PRIORITY_CUSTOMS', 'in flight'], ['PRIORITY_CUSTOMS', 'not carried out']])]).find((x) => x.kind === 'PRIORITY_CUSTOMS')!.outcomes!.n === 12);
ok('stricter bars an admin sets can take it away', !standings([acc('PRIORITY_CUSTOMS', 30, 30)], good, { approve: 0.95, outcome: 0.95 }).find((x) => x.kind === 'PRIORITY_CUSTOMS')!.earned);
const E = (x: any) => ({ id: 'b', actor: 'admin', recordedAt: 5, ...x }) as any;
ok('bars come from the last valid setting, defaults before', projectBars([]).approve === DEFAULT_BARS.approve && projectBars([E({ type: 'AUTONOMY_BARS_SET', approve: 0.9, outcome: 0.8 }), E({ type: 'AUTONOMY_BARS_SET', approve: 2, outcome: 0.5 })]).approve === 0.9);
// acting alone: only earned kinds, and still within the money limits
const a = (id: string, kind: string, costInr: number) => ({ id, kind, costInr, avoidedInr: costInr * 3, uses: [] });
const plan = { actions: [a('1', 'PRIORITY_CUSTOMS', 5000), a('2', 'HOT_BOX', 5000), a('3', 'PRIORITY_CUSTOMS', 10_000_000)], resources: [] } as any;
const lim = { ...DEFAULT_LIMITS, level: 2 as const };
const alone = withinLimits(plan, lim, earnedKinds(st));
ok('at “Act alone”, only kinds that earned it are ordered alone', alone.includes('1') && !alone.includes('2'));
ok('and never above the per-move limit', !alone.includes('3'));
ok('below “Act alone” nothing is ordered alone', withinLimits(plan, { ...lim, level: 1 as const }, earnedKinds(st)).length === 0);
done();
