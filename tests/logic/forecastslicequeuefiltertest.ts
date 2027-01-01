// Forecasts by slice queue filter (#2094): attention means what the slice row already warns about.
import { ok, done } from './_ok';
import { filterForecastSlices, rangeOff, type ForecastSliceQueue } from '../../src/kernel/mforecast';

const slice = (share: number | null, n = 10, lean = false) => ({
  fc: { coverage: share == null ? null : { share, n }, ...(lean ? { lean: { way: 'more' as const, all: true, fromWeek: 1 } } : {}) },
});
const slices = [
  slice(0.8), // checked and steady
  slice(0.5), // range off: too few inside
  slice(1), // range off: everything inside, range too wide to mean anything
  slice(0.8, 10, true), // leaning one way
  slice(null), // too few past weeks to check
  slice(0.5, 4), // only 4 checked: unchecked, not off
  slice(0.65), // exactly 65% inside: not off
  slice(0.95), // exactly 95% inside: not off
  slice(0.8, 5), // exactly 5 checked: checked
  slice(0.4, 10, true), // off and leaning at once
];
const idx = (q: ForecastSliceQueue) => filterForecastSlices(slices, q).map((s) => slices.indexOf(s)).join(',');
ok('all keeps every slice in order', idx('all') === '0,1,2,3,4,5,6,7,8,9');
ok('range off is under 65% or over 95% of at least 5 checked', idx('off') === '1,2,9');
ok('leaning one way', idx('leaning') === '3,9');
ok('too few to check is no coverage or under 5 checked', idx('unchecked') === '4,5');
ok('needs attention gathers every warning the row states', idx('attention') === '1,2,3,4,5,9');
ok('checked and steady is the rest', idx('steady') === '0,6,7,8');
ok('attention and steady partition the slices', filterForecastSlices(slices, 'attention').length + filterForecastSlices(slices, 'steady').length === slices.length);
ok('exactly 65% or 95% inside is not off', !rangeOff(slices[6].fc) && !rangeOff(slices[7].fc));
ok('exactly 5 checked weeks can be off', rangeOff(slice(0.4, 5).fc));
ok('under 5 checked weeks is never off, however wild', !rangeOff(slices[5].fc));
ok('no slices, no queue entries', filterForecastSlices([], 'attention').length === 0);
done();
