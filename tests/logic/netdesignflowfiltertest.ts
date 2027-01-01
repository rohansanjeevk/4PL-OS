// The network-design flow queue filter (#2022): queues follow the chosen route against today’s
// and any planned leg on it; new-route and same-route partition the flows with a chosen route.
import { ok, done } from './_ok';
import { filterFlows, type DFlow, type FlowQueue } from '../../src/kernel/netdesign';

type Row = Pick<DFlow, 'current' | 'id' | 'routes'>;
const route = (id: string, basis: 'history' | 'planned') => ({ id, legs: [{ basis }] });
const rows = [
  { id: 'a', current: 'r1', routes: [route('r1', 'history'), route('r2', 'history')] },
  { id: 'b', current: 'r1', routes: [route('r1', 'planned'), route('r2', 'history')] },
  { id: 'c', current: 'r1', routes: [route('r1', 'history'), route('r2', 'planned')] },
  { id: 'd', current: 'r1', routes: [route('r1', 'history')] },
] as unknown as Row[];
const choice = { a: 'r2', b: 'r1', c: 'r2' };
const ids = (q: FlowQueue) => filterFlows(rows, choice, q).map((f) => f.id).join(',');

ok('all shows every flow', ids('all') === 'a,b,c,d');
ok('new route is only flows moved off today’s route', ids('moved') === 'a,c');
ok('same route is only flows keeping today’s route', ids('same') === 'b');
ok('planned leg is only flows whose chosen route has one', ids('planned') === 'b,c');
ok('a flow with no chosen route is in no queue but all', !filterFlows(rows, choice, 'moved').some((f) => f.id === 'd') && !filterFlows(rows, choice, 'same').some((f) => f.id === 'd'));
ok('new-route and same-route partition the chosen flows', filterFlows(rows, choice, 'moved').length + filterFlows(rows, choice, 'same').length === 3);
ok('an empty list stays empty in every queue', (['moved', 'same', 'planned', 'all'] as const).every((q) => filterFlows([], choice, q).length === 0));
done();
