// Counter-offers queue filter (#1886): needs-a-person picks out the talks passed to a person,
// ended is every talk no longer open, and the queues agree with the record counts.
import { filterNegotiations, negotiationRecord, type NegotiationState } from '../../src/kernel/negotiation';
import { ok, done } from './_ok';

const row = (id: string, status: NegotiationState['status']) => ({ id, status, first: 100, ask: 90 });
const list = [row('open1', 'open'), row('person1', 'person'), row('settled1', 'settled'), row('stopped1', 'stopped'), row('open2', 'open'), row('person2', 'person')];
const ids = (q: Parameters<typeof filterNegotiations>[1]) => filterNegotiations(list, q).map((x) => x.id).join();

ok('all shows every talk in order', ids('all') === 'open1,person1,settled1,stopped1,open2,person2');
ok('needs a person picks out only the talks passed to a person', ids('person') === 'person1,person2');
ok('open, settled and stopped are their own queues', ids('open') === 'open1,open2' && ids('settled') === 'settled1' && ids('stopped') === 'stopped1');
ok('ended is every talk no longer open', ids('ended') === 'person1,settled1,stopped1,person2');
ok('open and ended partition the list', filterNegotiations(list, 'open').length + filterNegotiations(list, 'ended').length === list.length);
const rec = negotiationRecord(filterNegotiations(list, 'ended') as unknown as NegotiationState[]);
ok('the queues agree with the record counts', rec.person === filterNegotiations(list, 'person').length && rec.settled === filterNegotiations(list, 'settled').length && rec.stopped === filterNegotiations(list, 'stopped').length);
ok('no talks filters to nothing', filterNegotiations([], 'person').length === 0);
done();
