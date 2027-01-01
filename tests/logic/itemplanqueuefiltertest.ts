// Stock moves weighed-by-cost queue filter (#2064): needs attention is a move suggested or an
// option that could not be costed; move suggested and doing nothing cheapest partition the list.
import { ok, done } from './_ok';
import { filterItemPlans, type ItemPlan } from '../../src/kernel/transfercost';

type Row = Pick<ItemPlan, 'action' | 'options'> & { id: string };
const opt = (notCosted?: string) => ({ notCosted }) as ItemPlan['options'][number];
const move = { id: 'a', action: {} as ItemPlan['action'], options: [opt(), opt()] } satisfies Row;
const moveUncosted = { id: 'b', action: {} as ItemPlan['action'], options: [opt(), opt('no rate')] } satisfies Row;
const nothingUncosted = { id: 'c', action: null, options: [opt(), opt('no duty rate')] } satisfies Row;
const nothing = { id: 'd', action: null, options: [opt(), opt()] } satisfies Row;
const rows = [move, moveUncosted, nothingUncosted, nothing];
const ids = (q: Parameters<typeof filterItemPlans>[1]) => filterItemPlans(rows, q).map((r) => r.id).join(',');

ok('all items at risk is every item, in order', ids('all') === 'a,b,c,d');
ok('needs attention is a move suggested or an option not costed', ids('attention') === 'a,b,c');
ok('move suggested follows the action each row states', ids('move') === 'a,b');
ok('an option not costed, whichever way the item went', ids('notcosted') === 'b,c');
ok('doing nothing cheapest is no action, even with an uncosted option', ids('nothing') === 'c,d');
ok('move suggested and doing nothing cheapest partition the list', filterItemPlans(rows, 'move').length + filterItemPlans(rows, 'nothing').length === rows.length);
ok('an item can be both move suggested and not costed', ids('move').includes('b') && ids('notcosted').includes('b'));
ok('an empty list stays empty in every queue', (['attention', 'move', 'notcosted', 'nothing', 'all'] as const).every((q) => filterItemPlans([], q).length === 0));

done();
