// Exemption notifications queue filter (#1882): holding now uses the same from/to meanings as
// exemptionsFor, so a row with no dates holds now and also sits in the no-dates queue; not yet
// and ended are the dated rows either side of now, and all keeps the order.
import { filterExemptions, type Exemption } from '../../src/kernel/tariff';
import { ok, done } from './_ok';

const DAY = 86_400_000;
const at = 1_800_000_000_000;
const row = (id: string, from?: number, to?: number) => ({ id, ...(from != null ? { from } : {}), ...(to != null ? { to } : {}) }) as Pick<Exemption, 'from' | 'to'> & { id: string };
const list = [
  row('current', at - DAY, at + DAY),
  row('undated'),
  row('future', at + DAY),
  row('past', at - 2 * DAY, at - DAY),
  row('open-ended', at - DAY),
  row('starts-now', at),
  row('ends-now', undefined, at),
];
const ids = (q: Parameters<typeof filterExemptions>[1]) => filterExemptions(list, q, at).map((x) => x.id).join();

ok('all shows every notification in order', ids('all') === 'current,undated,future,past,open-ended,starts-now,ends-now');
ok('holding now includes undated, open-ended and boundary rows, never future or past', ids('now') === 'current,undated,open-ended,starts-now,ends-now');
ok('not yet and ended are the dated rows either side of now', ids('not-yet') === 'future' && ids('ended') === 'past');
ok('no dates given picks out only the undated row', ids('undated') === 'undated');
ok('holding, not yet and ended partition the list', filterExemptions(list, 'now', at).length + filterExemptions(list, 'not-yet', at).length + filterExemptions(list, 'ended', at).length === list.length);
ok('no notifications filters to nothing', filterExemptions([], 'now', at).length === 0);
done();
