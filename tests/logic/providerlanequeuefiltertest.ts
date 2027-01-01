// Compare providers lane queue filter (#2054): needs attention is too few ranked providers to rank the lane
// (below MIN_PEERS, as the caption states) or a provider too thin to rank (as its row states); too few to rank
// and ranked partition the lanes, and a ranked lane with a thin provider still needs attention.
import { ok, done } from './_ok';
import { filterLanes, type LaneCompare } from '../../src/kernel/providercompare';
import { MIN_PEERS } from '../../src/kernel/peers';

const lane = (from: string, ranked: number, thin: boolean): LaneCompare =>
  ({ mode: 'road', from, to: 'GGN', ranked, rows: [{ carrier: 'A', n: 10, thin, cells: {} }] }) as unknown as LaneCompare;

const rankedClean = lane('AAA', MIN_PEERS, false);
const rankedThin = lane('BBB', MIN_PEERS + 1, true);
const fewClean = lane('CCC', MIN_PEERS - 1, false);
const fewThin = lane('DDD', 0, true);
const lanes = [rankedClean, rankedThin, fewClean, fewThin];
const froms = (q: Parameters<typeof filterLanes>[1]) => filterLanes(lanes, q).map((l) => l.from).join(',');

ok('all lanes is every lane, in order', froms('all') === 'AAA,BBB,CCC,DDD');
ok('ranked is at least MIN_PEERS ranked providers, boundary included', froms('ranked') === 'AAA,BBB');
ok('too few to rank is below MIN_PEERS, and partitions with ranked', froms('few') === 'CCC,DDD' && filterLanes(lanes, 'few').length + filterLanes(lanes, 'ranked').length === lanes.length);
ok('has a thin provider follows the row thin fact', froms('thin') === 'BBB,DDD');
ok('needs attention is too few to rank or a thin provider, so a ranked thin lane is in', froms('attention') === 'BBB,CCC,DDD');
ok('a ranked lane with no thin provider needs no attention', !filterLanes(lanes, 'attention').includes(rankedClean));
ok('an empty list stays empty in every queue', (['attention', 'few', 'thin', 'ranked', 'all'] as const).every((q) => filterLanes([], q).length === 0));

done();
