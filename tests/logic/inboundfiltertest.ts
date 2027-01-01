// Inbound purchase-order queue filter (#1870): a purchase order is in a queue when one of its lines
// shows that status through lineStatus; needs attention is late or no word, and on track or shipped
// means every line, so the two never overlap.
import { filterInboundPos, lineStatus, type InboundQueue } from '../../src/kernel/inbound';
import { ok, done } from './_ok';

const D = 864e5;
const now = Date.parse('2026-12-20T06:00:00Z');
const line = (dueIn: number, extra: { readyAt?: number; qtyShipped?: number } = {}) => ({ dueAt: now + dueIn * D, qty: 10, ...extra });
const pos = [
  { id: 'silent-1', lines: [line(10)] },
  { id: 'late-1', lines: [line(-2)] },
  { id: 'moving-1', lines: [line(10, { readyAt: now + D }), line(9, { qtyShipped: 10 })] },
  { id: 'mixed-1', lines: [line(10, { readyAt: now + 9 * D }), line(12)] },
  { id: 'shipped-1', lines: [line(-2, { qtyShipped: 10 })] },
  { id: 'empty-1', lines: [] },
];
const ids = (q: InboundQueue) => filterInboundPos(pos, q, now).map((p) => p.id).join();

ok('the fixtures read as the statuses the rows show', pos.slice(0, 5).map((p) => lineStatus(p.lines[0], now).status).join() === 'no word,late,on track,late,shipped');
ok('all shows every purchase order in list order', ids('all') === 'silent-1,late-1,moving-1,mixed-1,shipped-1,empty-1');
ok('late is a purchase order with a late line', ids('late') === 'late-1,mixed-1');
ok('no word yet is a purchase order with a silent line', ids('silent') === 'silent-1,mixed-1');
ok('needs attention is the union, each purchase order once', ids('attention') === 'silent-1,late-1,mixed-1');
ok('on track or shipped means every line, never needs attention too', ids('moving') === 'moving-1,shipped-1');
ok('no purchase orders filters to nothing', filterInboundPos([], 'attention', now).length === 0);
done();
