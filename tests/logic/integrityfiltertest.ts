// History integrity queue filter (#1940): needs attention is broken, never
// sealed, or intact with events since the seal; fully covered is intact with
// none since, and all keeps the order.
import { filterVerdicts, type Verdict, type VerdictQueue } from '../../src/kernel/chain';
import { ok, done } from './_ok';

const row = (shipmentId: string, status: Verdict['status'], since: number) => ({ shipmentId, status, since });
const list = [row('a', 'broken', 0), row('b', 'unsealed', 12), row('c', 'intact', 3), row('d', 'intact', 0), row('e', 'broken', 2), row('f', 'intact', 0)];
const keys = (q: VerdictQueue) => filterVerdicts(list, q).map((x) => x.shipmentId).join();

ok('all shows every history in order', keys('all') === 'a,b,c,d,e,f');
ok('needs attention is broken, never sealed or events since seal', keys('attention') === 'a,b,c,e');
ok('broken is only broken histories', keys('broken') === 'a,e');
ok('never sealed is only unsealed histories', keys('unsealed') === 'b');
ok('events since seal is only intact histories with newer events', keys('since') === 'c');
ok('fully covered is only intact histories with none since', keys('covered') === 'd,f');
ok('the four result queues partition the list', ['broken', 'unsealed', 'since', 'covered'].reduce((n, q) => n + filterVerdicts(list, q as VerdictQueue).length, 0) === list.length);
ok('no histories filters to nothing', filterVerdicts([], 'attention').length === 0);
done();
