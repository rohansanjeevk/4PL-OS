// EU carbon billed-lines queue filter (#2082): needs attention is a line outside the contract or one to
// ask the carrier about, settled is a line with nothing to claim here; the two partition the list, by
// the same verdict and outside-EU facts each line states.
import { ok, done } from './_ok';
import { filterCarbonLines, type CarbonLine } from '../../src/kernel/eucarbon';

const r = (key: string, verdict: CarbonLine['verdict'], outsideEu = false) => ({ key, verdict, outsideEu });
const rows = [r('a', 'finding'), r('b', 'question', true), r('c', 'ok'), r('d', 'accepted'), r('e', 'audit'), r('f', 'finding', true)];
const keys = (q: Parameters<typeof filterCarbonLines>[1]) => filterCarbonLines(rows, q).map((x) => x.key).join();

ok('all keeps every line in order', keys('all') === 'a,b,c,d,e,f');
ok('needs attention is outside the contract plus ask the carrier', keys('attention') === 'a,b,f');
ok('outside the contract is findings only', keys('finding') === 'a,f');
ok('ask the carrier is questions only', keys('question') === 'b');
ok('leg outside the EU is the flagged lines whatever the verdict', keys('outside') === 'b,f');
ok('nothing to claim here is matches, accepted and see-the-invoice lines', keys('settled') === 'c,d,e');
ok('needs attention and settled partition the list', filterCarbonLines(rows, 'attention').length + filterCarbonLines(rows, 'settled').length === rows.length);
ok('a finding on an outside leg is in both its queues, never settled', filterCarbonLines(rows, 'outside').every((x) => filterCarbonLines(rows, 'attention').includes(x) && !filterCarbonLines(rows, 'settled').includes(x)));
ok('a list with nothing to claim has an empty needs-attention queue', filterCarbonLines(rows.filter((x) => x.verdict === 'ok'), 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'finding', 'question', 'outside', 'settled', 'all'] as const).every((q) => filterCarbonLines([], q).length === 0));
done();
