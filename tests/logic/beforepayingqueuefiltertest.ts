// Before paying queue filter (#2046): needs attention is in doubt, cannot be checked, or past due; due within
// a week is a week or less left in whole days up, as the row states; past due, due within a week, due later and
// no due date partition the waiting rows, and a decided invoice is in no queue but all.
import { ok, done } from './_ok';
import { filterPayRows, type PayQueue } from '../../src/kernel/beforepaying';

const D = 864e5;
const now = 100 * D;
const row = (id: string, outcome: 'arrived' | 'agrees' | 'doubtful' | 'cannot' | 'decided', dueAt?: number) => ({ id, outcome, ...(dueAt != null ? { dueAt } : {}) });
const rows = [
  row('past', 'agrees', now - 1),
  row('soon', 'arrived', now + 7 * D),
  row('just-soon', 'agrees', now + 6 * D + 1),
  row('later', 'agrees', now + 7 * D + 1),
  row('nodue', 'cannot'),
  row('doubt', 'doubtful', now + 30 * D),
  row('done', 'decided', now - 5 * D),
];
const ids = (q: PayQueue) => filterPayRows(rows, q, now).map((r) => r.id);

ok('all keeps every row in order', ids('all').join() === 'past,soon,just-soon,later,nodue,doubt,done');
ok('past due is a due day before now', ids('pastdue').join() === 'past');
ok('due within a week includes exactly a week left', ids('duesoon').join() === 'soon,just-soon');
ok('due later starts just past a week left', ids('later').join() === 'later,doubt');
ok('no due date is its own queue', ids('nodue').join() === 'nodue');
ok('needs attention is doubt, cannot, or past due', ids('attention').join() === 'past,nodue,doubt');
ok('the due queues partition the waiting rows', ids('pastdue').length + ids('duesoon').length + ids('later').length + ids('nodue').length === rows.length - 1);
ok('a decided invoice is in no queue but all', (['attention', 'pastdue', 'duesoon', 'later', 'nodue'] as const).every((q) => !ids(q).includes('done')));
ok('an empty list stays empty in every queue', (['attention', 'pastdue', 'duesoon', 'later', 'nodue', 'all'] as const).every((q) => filterPayRows([], q, now).length === 0));
done();
