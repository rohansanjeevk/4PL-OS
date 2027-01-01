// Carrier scorecards queue filter (#2076): needs attention is no score, or a score resting
// on fewer than all five parts, in the same meanings each row states; needs attention and
// all-five-parts partition the list, and scored is some-parts plus all-five.
import { filterCarrierScores, PARTS, type Part } from '../../src/kernel/carrierscore';
import { ok, done } from './_ok';

const row = (id: string, score: number | null, rests: number) => ({ id, score, restsOn: PARTS.slice(0, rests) as Part[] });
const list = [row('full', 90, 5), row('some', 80, 3), row('one', 70, 1), row('none', null, 0), row('none-some', null, 2)];
const ids = (q: Parameters<typeof filterCarrierScores>[1]) => filterCarrierScores(list, q).map((x) => x.id).join();

ok('all shows every carrier in order', ids('all') === 'full,some,one,none,none-some');
ok('needs attention is no score or fewer than all five parts', ids('attention') === 'some,one,none,none-some');
ok('no score picks out only the unscored, whatever parts they have', ids('no-score') === 'none,none-some');
ok('some parts and all five parts split the scored as their rows state', ids('some-parts') === 'some,one' && ids('all-parts') === 'full');
ok('scored is some parts plus all five parts', ids('scored') === 'full,some,one');
ok('needs attention and all five parts partition the list', filterCarrierScores(list, 'attention').length + filterCarrierScores(list, 'all-parts').length === list.length);
ok('no carriers filters to nothing', filterCarrierScores([], 'attention').length === 0);
done();
