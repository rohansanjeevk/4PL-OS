import { ok, done } from './_ok';
import { practiceFeedEvents, PRACTICE_FEED_IDS } from '../../src/kernel/practicefeeds';

const refuses = (at: number) => {
  try { practiceFeedEvents(at, 'asha'); return false; }
  catch (e) { return e instanceof RangeError && /sandbox clock date/.test(e.message); }
};
ok('non-finite and out-of-range dates are refused explicitly', [NaN, Infinity, -Infinity, 8.64e15 + 1, -8.64e15 - 1].every(refuses));
ok('the lower date boundary cannot supply weekday history and is refused', refuses(-8.64e15));
const mondayBefore = Date.UTC(2027, 0, 4, 3, 29); // 08:59 IST
const mondayAt = mondayBefore + 60_000;
const runs = (t: number) => practiceFeedEvents(t, 'asha').filter(e => e.type === 'DATA_IMPORTED' && e.sourceId === PRACTICE_FEED_IDS.usual).map(e => e.recordedAt);
const before = runs(mondayBefore), at = runs(mondayAt);
ok('normal history has 12 weekday runs in chronological order', before.length === 12 && before.every((t, i) => i === 0 || before[i - 1] < t));
ok('Monday run appears exactly at 09:00 IST', before[before.length - 1] === Date.UTC(2027, 0, 1, 3, 30) && at[at.length - 1] === mondayAt);
ok('a safely representable date near the lower boundary still generates history', practiceFeedEvents(-8.64e15 + 100 * 864e5, 'asha').length > 0);
done();
