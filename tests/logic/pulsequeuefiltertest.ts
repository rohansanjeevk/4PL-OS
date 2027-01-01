// Executive pulse measure queue filter (#2040): needs attention is a real change for the worse,
// improved a real change for the better, no better or worse the rest, by the same change mark each
// row states; the three queues partition the measures.
import { ok, done } from './_ok';
import { changeMark, filterPulseRows, type PulseQueue } from '../../src/kernel/execpulse';

const row = (id: string, verdict?: 'better' | 'worse' | 'changed' | 'unclear') => ({
  id,
  mark: changeMark(verdict ? { verdict, text: verdict, delta: 1 } : undefined),
});
const rows = [row('late', 'worse'), row('ontime', 'better'), row('cost', 'changed'), row('dq', 'worse'), row('tree', 'unclear'), row('flat')];
const ids = (q: PulseQueue) => filterPulseRows(rows, q).map((x) => x.id);

ok('all keeps every measure in order', ids('all').join() === 'late,ontime,cost,dq,tree,flat');
ok('needs attention is exactly the real changes for the worse', ids('attention').join() === 'late,dq');
ok('improved is exactly the real changes for the better', ids('improved').join() === 'ontime');
ok('no better or worse holds a real neutral change and untested figures', ids('steady').join() === 'cost,tree,flat');
ok('the three queues partition the measures', ids('attention').length + ids('improved').length + ids('steady').length === rows.length);
ok('a worse measure is never in improved or steady', !ids('improved').includes('late') && !ids('steady').includes('late'));
ok('an empty list stays empty in every queue', (['attention', 'improved', 'steady', 'all'] as const).every((q) => filterPulseRows([], q).length === 0));
done();
