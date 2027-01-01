// The IBP cycle picker queue filter (#1976): needs attention and signed partition the list by the same
// decision and signed facts each cycle states; a cycle with no decision yet is in neither the awaiting
// sign-off nor the signed queue.
import { ok, done } from './_ok';
import { filterCycles, type IbpCycle } from '../../src/kernel/ibpcycle';

const cycle = (id: string, over: Partial<IbpCycle>): IbpCycle => ({
  id,
  month: '2027-01',
  scope: 'team',
  approver: 'approver',
  stages: [],
  done: {},
  assumptions: [],
  scenarios: [],
  outcomes: [],
  simulated: true,
  ...over,
});
const decision = { scenarioId: 'consensus', owner: 'owner', action: 'Follow up', dueAt: 50, note: '', by: 'owner', at: 7 };
const undecided = cycle('undecided', {});
const awaiting = cycle('awaiting', { decision });
const signed = cycle('signed', { decision: { ...decision, signedBy: 'approver', signedAt: 8 } });
const rows = [undecided, awaiting, signed];
const ids = (q: Parameters<typeof filterCycles>[1]) => filterCycles(rows, q).map((c) => c.id).join(',');

ok('all cycles shows every row', ids('all') === 'undecided,awaiting,signed');
ok('needs attention is every cycle not signed yet', ids('attention') === 'undecided,awaiting');
ok('awaiting sign-off is a recorded decision nobody has signed', ids('awaiting') === 'awaiting');
ok('no decision yet is only the undecided cycle', ids('undecided') === 'undecided');
ok('signed is only the signed cycle', ids('signed') === 'signed');
ok(
  'needs attention and signed partition the list',
  filterCycles(rows, 'attention').length + filterCycles(rows, 'signed').length === rows.length,
);
ok('a cycle with no decision is never awaiting sign-off', !filterCycles(rows, 'awaiting').some((c) => c.id === 'undecided'));
ok('a signed cycle is never in needs attention', !filterCycles(rows, 'attention').some((c) => c.id === 'signed'));
ok('an empty list stays empty in every queue', (['attention', 'awaiting', 'undecided', 'signed', 'all'] as const).every((q) => filterCycles([], q).length === 0));
done();
