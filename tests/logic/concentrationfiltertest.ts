// Supplier risk concentration queue filter (#1906): one tier 1 supplier, a chokepoint behind every
// tier 1 supplier, or tier 1 suppliers all in one country — the meanings the row states. An item
// can sit in more than one queue, and all keeps the order.
import { filterConcentration, type ConcentrationQueue } from '../../src/kernel/suppliers';
import { ok, done } from './_ok';

const row = (sku: string, tier1: string[], chokepoints: string[], oneCountry?: string) => ({ sku, tier1, chokepoints, ...(oneCountry ? { oneCountry } : {}) });
const list = [
  row('one', ['a'], []),
  row('choke', ['a', 'b'], ['x']),
  row('country', ['a', 'b'], [], 'IN'),
  row('both', ['a'], ['x']),
  row('choke-country', ['a', 'b'], ['x'], 'IN'),
];
const skus = (q: ConcentrationQueue) => filterConcentration(list, q).map((c) => c.sku).join();

ok('all shows every item in order', skus('all') === 'one,choke,country,both,choke-country');
ok('one tier 1 is exactly one', skus('one-tier1') === 'one,both');
ok('chokepoint needs a supplier behind every tier 1', skus('chokepoint') === 'choke,both,choke-country');
ok('one country needs the recorded country', skus('one-country') === 'country,choke-country');
ok('no items filters to nothing', filterConcentration([], 'chokepoint').length === 0);
done();
