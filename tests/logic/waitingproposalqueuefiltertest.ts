// Agents waiting-for-a-person queue filter (#2060): needs attention is spends money, cost not
// known, or contacts someone, as each proposal card states; needs attention and
// spends-nothing-contacts-nobody partition the waiting proposals.
import { ok, done } from './_ok';
import { filterWaitingProposals, type WaitingProposalRow } from '../../src/kernel/agents/book';

const row = (id: string, moneyInr: number | null, contacts: string) => ({ id, moneyInr, contacts }) satisfies WaitingProposalRow & { id: string };
const quiet = row('a', 0, 'none');
const spends = row('b', 5000, 'none');
const contacts = row('c', 0, 'carrier');
const both = row('d', 9000, 'client');
const unknown = row('e', null, 'none');
const rows = [quiet, spends, contacts, both, unknown];
const ids = (q: Parameters<typeof filterWaitingProposals>[1]) => filterWaitingProposals(rows, q).map((r) => r.id).join(',');

ok('all waiting is every proposal, in order', ids('all') === 'a,b,c,d,e');
ok('needs attention is spends, unknown cost or contacts', ids('attention') === 'b,c,d,e');
ok('spends money follows the money each card states', ids('spends') === 'b,d');
ok('contacts someone follows the contacts each card states', ids('contacts') === 'c,d');
ok('spends nothing, contacts nobody partitions with needs attention', ids('quiet') === 'a' && filterWaitingProposals(rows, 'attention').length + filterWaitingProposals(rows, 'quiet').length === rows.length);
ok('a cost not known is never quiet', !filterWaitingProposals(rows, 'quiet').includes(unknown));
ok('an empty list stays empty in every queue', (['attention', 'spends', 'contacts', 'quiet', 'all'] as const).every((q) => filterWaitingProposals([], q).length === 0));

done();
