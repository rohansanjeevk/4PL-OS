// Recoveries queue filter (#1856): open/due mean what isOpen/chaseDue say.
import { ok, done } from './_ok';
import { chaseDue, filterRecoveries, isOpen, type RecoveryQueue, type RecoveryStatus } from '../../src/kernel/recovery';

const D = 864e5, now = 100 * D;
const c = (id: string, status: RecoveryStatus, nextChase: number | null) => ({ id, status, nextChase });
const cases = [
  c('a', 'raised', now - D),
  c('b', 'acknowledged', now + D),
  c('c', 'agreed', now),
  c('d', 'realised', null),
  c('e', 'rejected', null),
  c('f', 'written-off', null),
];
const ids = (q: RecoveryQueue, at = now) => filterRecoveries(cases, q, at).map((x) => x.id).join(',');

ok('all keeps every case in order', ids('all') === 'a,b,c,d,e,f');
ok('open is raised, acknowledged or agreed', ids('open') === 'a,b,c');
ok('due a chase is open and past its chase day, today included', ids('due') === 'a,c');
ok('finished is realised, rejected or written off', ids('finished') === 'd,e,f');
ok('open and finished counts agree with isOpen', filterRecoveries(cases, 'open', now).length === cases.filter(isOpen).length && filterRecoveries(cases, 'finished', now).length === cases.filter((x) => !isOpen(x)).length);
ok('due count agrees with chaseDue over open cases', filterRecoveries(cases, 'due', now).length === cases.filter((x) => isOpen(x) && chaseDue(x, now)).length);
ok('no clock: nothing is due, open and finished still shown', ids('due', Number.NaN) === '' && ids('open', Number.NaN) === 'a,b,c' && ids('finished', Number.NaN) === 'd,e,f');
ok('no cases, no queue entries', filterRecoveries([], 'due', now).length === 0);
done();
