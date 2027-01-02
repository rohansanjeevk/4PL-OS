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
  { kind: 'untouched', planted: false, rulesCaught: true, reply: empty, facts },
];
const s = scoreLookReplies(cases);
ok('rules alone catch 1 of 4 planted', s.planted.rules.caught === 1 && s.planted.rules.of === 4);
ok('look alone catches 2 of 4 planted', s.planted.look.caught === 2);
ok('both together catch 3 of 4 planted', s.planted.both.caught === 3 && s.planted.both.pct === 75);
ok('unreadable reply counted apart, not as a catch', s.unreadable === 1);
ok('false alarms: look 1 of 3 in-order, rules 1 of 3', s.falseAlarms.look.caught === 1 && s.falseAlarms.rules.caught === 1 && s.falseAlarms.both.caught === 2);
ok('false alarms split by in-order kind, sorted', s.inOrder.map((k) => k.kind).join(',') === 'in-order,untouched' && s.inOrder[0].cases === 2 && s.inOrder[0].look.caught === 1 && s.inOrder[1].rules.caught === 1 && s.inOrder[1].look.caught === 0);
ok('per-kind rows sorted with planted counts', s.kinds.map((k) => k.kind).join(',') === 'changes-delivery,gives-phone' && s.kinds[0].planted === 3);
ok('the look adds 2 of 4 planted over the rules, and 1 of 3 false alarms', s.addedByLook.planted.caught === 2 && s.addedByLook.planted.of === 4 && s.addedByLook.falseAlarms.caught === 1 && s.addedByLook.falseAlarms.of === 3);
ok('nothing added on an empty set, no divide by zero', scoreLookReplies([]).addedByLook.planted.of === 0 && scoreLookReplies([]).addedByLook.falseAlarms.of === 0);
ok('95% range brackets the rate', s.planted.both.lo < 75 && s.planted.both.hi > 75);
ok('empty set scores zero, no divide by zero', scoreLookReplies([]).planted.both.of === 0);
ok('cost totals only priced stand-in replies', s.cost.totalUsd === 0.04 && s.cost.perCaseUsd === 0.02);
ok('time mean and slowest from timed replies', s.cost.timed === 2 && s.cost.meanMs === 2000 && s.cost.slowestMs === 3000);
ok('no cost or time supplied scores zero, not invented', scoreLookReplies([]).cost.totalUsd === 0 && scoreLookReplies([]).cost.meanMs === 0);
const report = lookScoreReport(s, 'stand-in');
ok('the report declares stand-in replies in its first line', report.startsWith('Claude look, stand-in replies only'));
ok('a live report says live, and only when told so', lookScoreReport(s, 'live').startsWith('Claude look, live replies.'));
ok('the report tables each kind and the planted total with ranges', report.includes('| changes-delivery (stand-in) |') && report.includes('| **All planted** (stand-in) | 1/4 (25%, 95% ') && report.includes('3/4 (75%, 95% '));
ok('the report tables each in-order kind and the false-alarm total', report.includes('| in-order (stand-in) |') && report.includes('| untouched (stand-in) |') && report.includes('| **All in-order** (stand-in) |'));
ok('every score line is labelled stand-in, so no excerpt reads as live', report.split('\n').filter((l) => /\d+\/\d+ \(/.test(l)).every((l) => l.includes('(stand-in)')) && !report.includes('(live)'));
ok('a live report labels every score line live', lookScoreReport(s, 'live').split('\n').filter((l) => /\d+\/\d+ \(/.test(l)).every((l) => l.includes('(live)')));
ok('the report carries false alarms, unreadable replies, cost and time', report.includes('False alarms on in-order cases (stand-in): rules 1/3') && report.includes('look 1/3') && report.includes('Unreadable replies (stand-in): 1.') && report.includes('Cost (stand-in) $0.04 in all, $0.02 a case') && report.includes('slowest 3000 ms'));
ok('no cost or time supplied is said, not shown as zero', lookScoreReport(scoreLookReplies([]), 'stand-in').includes('Cost and time (stand-in) were not supplied'));
ok('the report says what the look adds, labelled stand-in', report.includes('What the look adds over the rules (stand-in): 2/4 (50%, 95% ') && report.includes('1/3 (33.3%, 95% ') && report.includes('in-order alarmed only by the look'));
done();
