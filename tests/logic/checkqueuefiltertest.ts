// Decision intelligence move queue filter (#2112): queues mean the lever kind each move row already states.
import { ok, done } from './_ok';
import { filterCheckRows, rankChecks, type CheckQueue } from '../../src/kernel/decisioncheck';

const moves = [
  { id: 'a', kind: 'PRIORITY_CUSTOMS', costInr: 400, avoidedInr: 1000 },
  { id: 'b', kind: 'HOT_BOX', costInr: 500, avoidedInr: 1000 },
  { id: 'c', kind: 'EXPRESS_ROAD', costInr: 300, avoidedInr: 1000 },
  { id: 'd', kind: 'PRIORITY_CUSTOMS', costInr: 200, avoidedInr: 1000 },
  { id: 'e', kind: 'HOT_BOX', costInr: 900, avoidedInr: 800 },
];
const rows = rankChecks(moves);
const ids = (q: CheckQueue) => filterCheckRows(rows, q).map((r) => r.move.id).join(',');

ok('all keeps every ranked move in rank order', ids('all') === rows.map((r) => r.move.id).join(','));
ok('priority customs is the customs moves', ids('PRIORITY_CUSTOMS') === 'a,d');
ok('priority discharge is the discharge moves', ids('HOT_BOX') === 'b');
ok('express final leg is the road moves', ids('EXPRESS_ROAD') === 'c');
ok(
  'the three kind queues partition the ranked moves',
  filterCheckRows(rows, 'PRIORITY_CUSTOMS').length + filterCheckRows(rows, 'HOT_BOX').length + filterCheckRows(rows, 'EXPRESS_ROAD').length === rows.length,
);
ok('a move is in exactly one kind queue', (['PRIORITY_CUSTOMS', 'HOT_BOX', 'EXPRESS_ROAD'] as CheckQueue[]).filter((q) => filterCheckRows(rows, q).includes(rows[0])).length === 1);
ok('an unranked move is in no queue', !ids('all').includes('e'));
ok('no rows, no queue entries', filterCheckRows([], 'HOT_BOX').length === 0);
done();
