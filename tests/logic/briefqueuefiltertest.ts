// Tower lead brief queue filter (#2102): queues mean what each row already states.
import { ok, done } from './_ok';
import { filterBriefMembers, type BriefQueue } from '../../src/kernel/leadqueue';

const rows = [
  { state: 'open', severity: 'critical' },
  { state: 'acknowledged', severity: 'high' },
  { state: 'open', severity: 'medium' },
  { state: 'acknowledged', severity: 'low' },
  { state: 'resolved', severity: 'critical' },
  { state: 'cleared', severity: 'high' },
] as const;
const idx = (q: BriefQueue) => filterBriefMembers(rows, q).map((r) => rows.indexOf(r)).join(',');
ok('all keeps every exception in order', idx('all') === '0,1,2,3,4,5');
ok('needs attention is still open and high or critical', idx('attention') === '0,1');
ok('still open is open or acknowledged', idx('open') === '0,1,2,3');
ok('settled is resolved or cleared', idx('settled') === '4,5');
ok('still open and settled partition the brief', filterBriefMembers(rows, 'open').length + filterBriefMembers(rows, 'settled').length === rows.length);
ok('a settled exception never needs attention, however severe', !filterBriefMembers(rows, 'attention').includes(rows[4]));
ok('no exceptions, no queue entries', filterBriefMembers([], 'attention').length === 0);
done();
