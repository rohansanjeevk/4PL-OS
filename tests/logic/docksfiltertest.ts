// Docks book-or-move queue filter (#1898): to book and to move partition the list (the bulk
// actions' meanings), needs-its-own-approval is moves at a client's own site only — a booking
// there is not in it — and all keeps the order.
import { filterProposals, type ProposalQueue } from '../../src/kernel/docks';
import { ok, done } from './_ok';

const prop = (key: string, kind: 'book' | 'move', clientSite = false) => ({ key, kind, clientSite });
const list = [prop('book-1', 'book'), prop('move-1', 'move'), prop('move-client', 'move', true), prop('book-client', 'book', true), prop('move-2', 'move')];
const keys = (q: ProposalQueue) => filterProposals(list, q).map((x) => x.key).join();

ok('all shows every proposal in order', keys('all') === 'book-1,move-1,move-client,book-client,move-2');
ok('to book is bookings only', keys('book') === 'book-1,book-client');
ok('to move is moves only', keys('move') === 'move-1,move-client,move-2');
ok('own approval is client-site moves only, not bookings there', keys('own-approval') === 'move-client');
ok('book and move partition the list', filterProposals(list, 'book').length + filterProposals(list, 'move').length === list.length);
ok('own approval sits inside move', filterProposals(list, 'own-approval').every((p) => filterProposals(list, 'move').includes(p)));
ok('no proposals filters to nothing', filterProposals([], 'own-approval').length === 0);
done();
