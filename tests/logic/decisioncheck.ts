import { rankChecks, valueOfCheck } from '../../src/kernel/decisioncheck';
import { ok, done } from './_ok';

const move = { id: 'a', costInr: 400, avoidedInr: 1000 };
const other = { ...move, id: 'b', costInr: 500 };
const rows = rankChecks([move, other, { ...move, costInr: 0 }, { ...move, avoidedInr: 400 }, { ...move, costInr: NaN }]);
ok('rank only decisions that can change', rows.length === 2 && rows[0].move === other);
ok('peak value at the break-even probability', rows[1].threshold === 0.4 && rows[1].ceiling === 240);
const check = (chance: number, overhead = 0, replyMinutes = 5) =>
  valueOfCheck(move, { chance, overhead, replyMinutes, cutoffMinutes: 10 });
const low = check(20, 25);
ok('skip now but a positive answer changes that', low?.status === 'ready' && low.now === 0 && low.afterCheck === 95 && low.worthChecking);
const high = check(80, 80);
ok('act now when checking only breaks even', high?.status === 'ready' && high.now === 400 && high.gross === 80 && !high.worthChecking);
const peak = check(40);
ok('maximum is attained at indifference', peak?.status === 'ready' && peak.gross === rows[1].ceiling);
for (const p of [0, 100]) {
  const certain = check(p);
  ok('certainty has zero information value at ' + p, certain?.status === 'ready' && certain.gross === 0);
}
ok('no time to act at or past cutoff', check(40, 0, 10)?.status === 'late' && check(40, 0, 11)?.status === 'late');
ok('bad assumptions never produce a recommendation', [check(-1), check(101), check(NaN), check(50, -1), check(50, 0, -1), check(50, Infinity)].every((v) => v === null));
ok('value stays within the ceiling for every whole percent', Array.from({ length: 101 }, (_, i) => check(i)).every((r) =>
  r?.status === 'ready' && r.gross >= 0 && r.gross <= 240));
done();
