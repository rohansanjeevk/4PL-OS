// Demurrage/detention queue filter (#1890): charging/soon/free partition the running clocks
// in the same daysToCharge meanings the header stats use; no running clock, no queue.
import { filterDndBoxes, WARN_DAYS } from '../../src/kernel/dnd';
import { ok, done } from './_ok';

const row = (ref: string, daysToCharge: number | null) => ({ ref, daysToCharge });
const list = [row('charging', -1.5), row('at-zero', 0), row('soon', WARN_DAYS), row('just-soon', 0.5), row('free', WARN_DAYS + 0.1), row('closed', null)];
const refs = (q: Parameters<typeof filterDndBoxes>[1]) => filterDndBoxes(list, q).map((x) => x.ref).join();

ok('all shows every row in order', refs('all') === 'charging,at-zero,soon,just-soon,free,closed');
ok('charging is free time run out, zero included', refs('charging') === 'charging,at-zero');
ok('soon ends within the warning window', refs('soon') === 'soon,just-soon');
ok('free is beyond the window, and no clock is in no queue', refs('free') === 'free');
ok('the three queues partition the running clocks', filterDndBoxes(list, 'charging').length + filterDndBoxes(list, 'soon').length + filterDndBoxes(list, 'free').length === list.length - 1);
ok('nothing filters to nothing', filterDndBoxes([], 'soon').length === 0);
done();
