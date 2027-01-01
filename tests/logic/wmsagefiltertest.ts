// The practice stock-age queue filter (#1956): 91+ days and date unknown use the same band and
// unknown count each item row states, needs attention is either, all keeps everything, order kept.
import { ok, done } from './_ok';
import { filterAgeRows } from '../../src/kernel/wmsage';
import type { WarehouseAgeRow } from '../../src/kernel/metrics';

const row = (sku: string, bands: WarehouseAgeRow['bands'], unknown: number): WarehouseAgeRow => ({ sku, bands, unknown });
const rows = [
  row('fresh', [3, 1, 0, 0], 0),
  row('old', [0, 0, 1, 2], 0),
  row('undated', [1, 0, 0, 0], 2),
  row('both', [0, 0, 0, 1], 1),
];
const skus = (queue: Parameters<typeof filterAgeRows>[1]) => filterAgeRows(rows, queue).map((r) => r.sku).join(',');

ok('91+ days keeps only items with a pallet in the 91+ band', skus('old') === 'old,both');
ok('date unknown keeps only items with an unknown putaway date', skus('unknown') === 'undated,both');
ok('needs attention is 91+ or date unknown, counted once', skus('attention') === 'old,undated,both');
ok('all keeps everything in order', skus('all') === 'fresh,old,undated,both');
ok('an empty list stays empty in every queue', filterAgeRows([], 'attention').length === 0 && filterAgeRows([], 'all').length === 0);

done();
