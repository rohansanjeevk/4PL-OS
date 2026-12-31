// The kept-forecast queue filter (#1972): missed, inside-every-range and month-not-over partition the list,
// a forecast whose month is not over is never scored, and the current month itself is waiting, not scored.
import { ok, done } from './_ok';
import { filterKeptForecasts, type KeptForecastQueue } from '../../src/kernel/monthend';

const rows = [
  { id: 'a', month: '2026-11', inside: 3 },
  { id: 'b', month: '2026-11', inside: 2 },
  { id: 'c', month: '2026-10', inside: 0 },
  { id: 'd', month: '2026-12', inside: null },
  { id: 'e', month: '2027-01', inside: null },
];
const ids = (q: KeptForecastQueue) => filterKeptForecasts(rows, q, '2026-12').map((r) => r.id).join(',');

ok('all kept shows every forecast', ids('all') === 'a,b,c,d,e');
ok('inside every range is only the scored 3 of 3', ids('inside') === 'a');
ok('missed a range is the scored forecasts under 3 of 3', ids('missed') === 'b,c');
ok('month not over is the current and later months', ids('waiting') === 'd,e');
ok('the three queues partition the list',
  filterKeptForecasts(rows, 'missed', '2026-12').length +
    filterKeptForecasts(rows, 'inside', '2026-12').length +
    filterKeptForecasts(rows, 'waiting', '2026-12').length === rows.length);
ok('a forecast whose month is not over is never scored',
  !filterKeptForecasts(rows, 'missed', '2026-12').some((r) => r.inside == null) &&
    !filterKeptForecasts(rows, 'inside', '2026-12').some((r) => r.inside == null));
ok('an empty list stays empty in every queue',
  (['missed', 'inside', 'waiting', 'all'] as const).every((q) => filterKeptForecasts([], q, '2026-12').length === 0));
done();
