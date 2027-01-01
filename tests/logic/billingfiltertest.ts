// Client invoice queue filter (#1860): needs approval is draft.
import { ok, done } from './_ok';
import { filterClientInvoices, type ClientInvoiceQueue } from '../../src/kernel/billing';

const inv = [
  { id: 'a', status: 'draft' as const },
  { id: 'b', status: 'approved' as const },
  { id: 'c', status: 'void' as const },
  { id: 'd', status: 'draft' as const },
];
const ids = (q: ClientInvoiceQueue) => filterClientInvoices(inv, q).map((i) => i.id).join(',');
ok('all keeps every invoice in order', ids('all') === 'a,b,c,d');
ok('needs approval is draft only', ids('draft') === 'a,d');
ok('approved and void are their own queues', ids('approved') === 'b' && ids('void') === 'c');
ok('queues partition the list', (['draft', 'approved', 'void'] as const).reduce((n, q) => n + filterClientInvoices(inv, q).length, 0) === inv.length);
ok('no invoices, no queue entries', filterClientInvoices([], 'draft').length === 0);
done();
