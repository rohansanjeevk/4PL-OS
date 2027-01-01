// #1910: the Chase carriers queue filter: waiting for a person, approved but not sent, sent, dismissed, all.
import { ok, done } from './_ok';
import { filterChases } from '../../src/kernel/outreach';

const rows = [
  { id: 'a', status: 'drafted' as const },
  { id: 'b', status: 'approved' as const },
  { id: 'c', status: 'sent' as const },
  { id: 'd', status: 'dismissed' as const },
  { id: 'e', status: 'drafted' as const },
];
const ids = (q: Parameters<typeof filterChases>[1]) => filterChases(rows, q).map((r) => r.id).join();
ok('waiting is the drafted chases, in list order', ids('waiting') === 'a,e', ids('waiting'));
ok('approved, sent and dismissed are their own queues', ids('approved') === 'b' && ids('sent') === 'c' && ids('dismissed') === 'd');
ok('all keeps every chase', ids('all') === 'a,b,c,d,e');
ok('an empty list stays empty in every queue', filterChases([], 'waiting').length === 0 && filterChases([], 'all').length === 0);
done();
