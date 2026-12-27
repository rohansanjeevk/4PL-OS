// The browser tests fix the seed of the practice shipments (#879); everyone else gets a new random set each time.
import { ok, done } from './_ok';
import { makePlan, newBatchSeed } from '../../src/kernel/sim';

const g = globalThis as { __PRACTICE_SEED?: number };
delete g.__PRACTICE_SEED;
ok('without a fixed seed, two batches differ', newBatchSeed(0, 100, 0) !== newBatchSeed(0, 100, 0));
g.__PRACTICE_SEED = 1;
const a = newBatchSeed(0, 100, 0);
ok('with one, the same batch comes out again', a === newBatchSeed(0, 100, 0) && Number.isInteger(a) && a >= 0 && a < 1e9);
ok('the history batch is not the first one again', newBatchSeed(0, 150, 60) !== a);
ok('a second batch on a fuller book is not the first one again', newBatchSeed(100, 100, 0) !== a);
const t = Date.UTC(2026, 11, 23);
ok('so the shipments are the same', JSON.stringify(makePlan(3, a, t)) === JSON.stringify(makePlan(3, newBatchSeed(0, 100, 0), t)));
g.__PRACTICE_SEED = 2;
ok('another seed gives other shipments', newBatchSeed(0, 100, 0) !== a);
delete g.__PRACTICE_SEED;
done();
