import { ok, done } from './_ok';
import { excludedPracticeAwards } from '../../src/kernel/marketstatementview';
import type { PracticeAward, PracticeStatement } from '../../src/kernel/marketpractice';

const award = (id: string, provider = 'provider-a', at = Date.UTC(2026, 11, 5)): PracticeAward => ({ id, requestId: id, quoteId: id, provider, kind: 'spot', at, amount: 100, feePct: 5, fee: 5, gstPct: 18, gst: 0.9, assumption: 'Simulated' });
const included = award('one');
const statement: PracticeStatement = { provider: 'provider-a', month: '2026-12', awards: [included], approvedBy: 'user', approvedAt: Date.UTC(2026, 11, 6) };
const second = award('two'), third = award('three');
ok('no approved statement has no exclusions', excludedPracticeAwards([included, second], undefined).length === 0);
ok('all included awards leave no exclusions', excludedPracticeAwards([included], statement).length === 0);
ok('a later award is identified without changing the approved snapshot', excludedPracticeAwards([included, second], statement)[0] === second && statement.awards.length === 1);
ok('multiple excluded awards retain their identity and order', excludedPracticeAwards([third, included, second], statement).map((a) => a.id).join(',') === 'three,two');
ok('different providers and months are excluded from the excluded list', excludedPracticeAwards([included, award('other-provider', 'provider-b'), award('other-month', 'provider-a', Date.UTC(2027, 0, 1))], statement).length === 0);
done();
