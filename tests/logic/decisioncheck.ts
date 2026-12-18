import { decisionBands, rankChecks, valueOfCheck } from '../../src/kernel/decisioncheck';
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
const noisy = (hit: number, falseAlarm: number) => valueOfCheck(move, {
  chance: 50, overhead: 10, replyMinutes: 1, cutoffMinutes: 10, hit, falseAlarm,
});
const mixed = noisy(80, 20);
ok('unreliable replies reduce the value', mixed?.status === 'ready' && mixed.net === 90 && mixed.yes === 'commit' && mixed.no === 'skip');
const blind = noisy(50, 50);
ok('a random reply adds no information', blind?.status === 'ready' && blind.net === -10 && blind.yes === blind.no);
const inverse = noisy(0, 100);
ok('an inverted signal reverses the choices', inverse?.status === 'ready' && inverse.no === 'commit' && inverse.yes === 'skip');
const silent = noisy(0, 0);
ok('a reply with zero probability is marked impossible', silent?.status === 'ready' && silent.yes === 'impossible');
ok('invalid rates are rejected', !noisy(101, 0) && !noisy(90, NaN));
const wait = (response: number, chance = 50) => valueOfCheck(move, {
  chance, overhead: 50, replyMinutes: 5, cutoffMinutes: 10, response,
});
const half = wait(50);
ok('half the information gain but full cost', half?.status === 'ready' && half.net === 50 && half.afterCheck === 150 && half.breakEvenResponse === 25);
const none = wait(0);
ok('silence preserves the immediate choice', none?.status === 'ready' && none.fallback === 'commit' && none.net === -50);
const skip = wait(0, 20);
ok('silence does not force spending', skip?.status === 'ready' && skip.fallback === 'skip' && skip.afterCheck === -50);
const tie = wait(25);
ok('no benefit at break-even', tie?.status === 'ready' && !tie.worthChecking && tie.net === 0);
ok('reject invalid response probabilities', !wait(-1) && !wait(101) && !wait(NaN));
const inputs = { chance: 39.5, overhead: 60, replyMinutes: 2, cutoffMinutes: 5 };
const bands = decisionBands(move, inputs);
ok('skip, check and commit ranges include break-even edges',
  bands.map((x) => x.from + '-' + x.to + ' ' + x.choice).join() === '0-10 Skip,11-84 Check first,85-100 Commit now');
ok('fractional estimate is preserved', inputs.chance === 39.5);
const noReplyBands = decisionBands(move, { ...inputs, response: 0 });
ok('silence leaves the immediate tie at 40%', noReplyBands.length === 3 && noReplyBands[1].from === 40 && noReplyBands[1].to === 40 && noReplyBands[1].choice === 'Skip or commit');
ok('no bands after cutoff', decisionBands(move, { ...inputs, replyMinutes: 5 }).length === 0);
ok('invalid assumptions cannot yield bands', decisionBands(move, { ...inputs, chance: NaN }).length === 0);
done();
