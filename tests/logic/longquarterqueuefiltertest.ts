// Long horizon plan-by-quarter queue filter (#2072): needs attention is every quarter not enough
// everywhere, by the same per-resource status each row states; a missing status counts as not judged.
import { ok, done } from './_ok';
import { filterPlanQuarters, type PlanQuarterQueue, type QuarterRow } from '../../src/kernel/longplan';

const row = (quarter: string, status: QuarterRow['status']) => ({ quarter, status });
const rows = [
  row('2027 Q2', { site: 'enough', fleet: 'enough', docks: 'enough' }),
  row('2027 Q3', { site: 'short', fleet: 'enough', docks: 'enough' }),
  row('2027 Q4', { site: 'enough', fleet: 'at risk', docks: 'not judged' }),
  row('2028 Q1', { site: 'short', fleet: 'at risk', docks: 'not judged' }),
  row('2028 Q2', {}),
];
const ids = (q: PlanQuarterQueue) => filterPlanQuarters(rows, q).map((r) => r.quarter).join(',');

ok('all quarters is every quarter, in order', ids('all') === '2027 Q2,2027 Q3,2027 Q4,2028 Q1,2028 Q2');
ok('needs attention is every quarter not enough everywhere', ids('attention') === '2027 Q3,2027 Q4,2028 Q1,2028 Q2');
ok('short somewhere is a short status on any resource', ids('short') === '2027 Q3,2028 Q1');
ok('at risk somewhere is an at-risk status on any resource', ids('atrisk') === '2027 Q4,2028 Q1');
ok('not judged somewhere includes a quarter with no status on record', ids('notjudged') === '2027 Q4,2028 Q1,2028 Q2');
ok('enough everywhere needs every resource enough', ids('enough') === '2027 Q2');
ok('a quarter can be short, at risk and not judged at once', ['short', 'atrisk', 'notjudged'].every((q) => ids(q as PlanQuarterQueue).includes('2028 Q1')));
ok('needs attention and enough everywhere partition the list', filterPlanQuarters(rows, 'attention').length + filterPlanQuarters(rows, 'enough').length === rows.length);
ok('an empty list stays empty in every queue', (['attention', 'short', 'atrisk', 'notjudged', 'enough', 'all'] as const).every((q) => filterPlanQuarters([], q).length === 0));

done();
