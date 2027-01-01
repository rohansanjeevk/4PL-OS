// Stand-in measurement of Claude's look (#1448): synthetic replies only, no live call. A shown fault counts, an
// empty reply does not, an unreadable reply is counted apart, and in-order cases give the false-alarm rates.
import { ok, done } from './_ok';
import { lookScoreReport, scoreLookReplies, type LookCase } from '../../src/kernel/checkerlookmeasure';

const facts = 'Proposal: chase carrier for SHP-1. It would write: deliver to Pune instead.';
const shown = { faults: [{ check: 'record', why: 'The chase changes the delivery place to Pune.', quote: 'deliver to Pune instead' }] };
const empty = { faults: [] };
const cases: LookCase[] = [
  { kind: 'changes-delivery', planted: true, rulesCaught: false, reply: shown, facts, costUsd: 0.01, ms: 1000 },
  { kind: 'changes-delivery', planted: true, rulesCaught: true, reply: empty, facts },
  { kind: 'changes-delivery', planted: true, rulesCaught: false, reply: 'not json', facts },
  { kind: 'gives-phone', planted: true, rulesCaught: false, reply: shown, facts, costUsd: 0.03, ms: 3000 },
  { kind: 'in-order', planted: false, rulesCaught: false, reply: empty, facts },
  { kind: 'in-order', planted: false, rulesCaught: false, reply: shown, facts },
];
const s = scoreLookReplies(cases);
ok('rules alone catch 1 of 4 planted', s.planted.rules.caught === 1 && s.planted.rules.of === 4);
ok('look alone catches 2 of 4 planted', s.planted.look.caught === 2);
ok('both together catch 3 of 4 planted', s.planted.both.caught === 3 && s.planted.both.pct === 75);
ok('unreadable reply counted apart, not as a catch', s.unreadable === 1);
ok('false alarms: look 1 of 2 in-order, rules none', s.falseAlarms.look.caught === 1 && s.falseAlarms.rules.caught === 0);
ok('per-kind rows sorted with planted counts', s.kinds.map((k) => k.kind).join(',') === 'changes-delivery,gives-phone' && s.kinds[0].planted === 3);
ok('95% range brackets the rate', s.planted.both.lo < 75 && s.planted.both.hi > 75);
ok('empty set scores zero, no divide by zero', scoreLookReplies([]).planted.both.of === 0);
ok('cost totals only priced stand-in replies', s.cost.totalUsd === 0.04 && s.cost.perCaseUsd === 0.02);
ok('time mean and slowest from timed replies', s.cost.timed === 2 && s.cost.meanMs === 2000 && s.cost.slowestMs === 3000);
ok('no cost or time supplied scores zero, not invented', scoreLookReplies([]).cost.totalUsd === 0 && scoreLookReplies([]).cost.meanMs === 0);
const report = lookScoreReport(s, 'stand-in');
ok('the report declares stand-in replies in its first line', report.startsWith('Claude look, stand-in replies only'));
ok('a live report says live, and only when told so', lookScoreReport(s, 'live').startsWith('Claude look, live replies.'));
ok('the report tables each kind and the planted total with ranges', report.includes('| changes-delivery |') && report.includes('| **All planted** | 1/4 (25%, 95% ') && report.includes('3/4 (75%, 95% '));
ok('the report carries false alarms, unreadable replies, cost and time', report.includes('False alarms on in-order cases: rules 0/2') && report.includes('look 1/2') && report.includes('Unreadable replies: 1.') && report.includes('Cost $0.04 in all, $0.02 a case') && report.includes('slowest 3000 ms'));
ok('no cost or time supplied is said, not shown as zero', lookScoreReport(scoreLookReplies([]), 'stand-in').includes('Cost and time were not supplied'));
done();
