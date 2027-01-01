// Forecast and space weeks queue filter (#2092): attention means what the week row already warns about.
import { ok, done } from './_ok';
import { filterLaneWeeks, type LaneWeekQueue } from '../../src/kernel/allocation';

const wk = (past: boolean, spaceShort = 0, minAtRisk = 0, unallocated = 0, carriers: { held: number; used: number; short: number }[] = []) => ({ past, spaceShort, minAtRisk, unallocated, carriers });
const weeks = [
  wk(true), // past, quiet
  wk(true, 0, 0, 0, [{ held: 5, used: 3, short: 2 }]), // past, short of a minimum
  wk(false), // this week or coming, quiet
  wk(false, 4), // forecast above the space held
  wk(false, 0, 3), // minimum at risk
  wk(false, 0, 0, 2), // suggested volume with no space held
  wk(false, 0, 0, 0, [{ held: 5, used: 7, short: 0 }]), // a carrier over the space held
  wk(false, 0, 0, 0, [{ held: 5, used: 5, short: 0 }]), // exactly the space held: quiet
];
const idx = (q: LaneWeekQueue) => filterLaneWeeks(weeks, q).map((w) => weeks.indexOf(w)).join(',');
ok('all keeps every week in order', idx('all') === '0,1,2,3,4,5,6,7');
ok('past weeks are the finished ones', idx('past') === '0,1');
ok('coming weeks are this week on', idx('coming') === '2,3,4,5,6,7');
ok('past and coming partition the weeks', filterLaneWeeks(weeks, 'past').length + filterLaneWeeks(weeks, 'coming').length === weeks.length);
ok('forecast above space is spaceShort alone', idx('space') === '3');
ok('minimum at risk or already short', idx('minimum') === '1,4');
ok('needs attention gathers every warning the row states', idx('attention') === '1,3,4,5,6');
ok('exactly the space held needs no attention', !filterLaneWeeks(weeks, 'attention').includes(weeks[7]));
ok('no weeks, no queue entries', filterLaneWeeks([], 'attention').length === 0);
done();
