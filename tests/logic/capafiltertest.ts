// Quality/CAPA queue filter (#1842): awaiting/overdue mean what the summary counts.
import { ok, done } from './_ok';
import { filterCapaCases, type CapaCase } from '../../src/kernel/capa';

const D = 864e5, now = 100 * D;
const base = { title: 't', source: 'exception' as const, sourceRef: 'x', openedAt: 90 * D, openedBy: 'a', simulated: true, whys: [], fishbone: '', plan: '', doText: '', check: '', act: '' };
const cases: CapaCase[] = [
  { ...base, id: 'awaiting-overdue', actions: [{ id: 'a1', text: 'fix', owner: 'o', dueAt: 99 * D, kind: 'corrective' }] },
  { ...base, id: 'awaiting-fresh', actions: [{ id: 'a2', text: 'fix', owner: 'o', dueAt: 110 * D, kind: 'corrective' }, { id: 'a3', text: 'old', owner: 'o', dueAt: 80 * D, kind: 'preventive', closedAt: 85 * D }] },
  { ...base, id: 'reviewed', actions: [{ id: 'a4', text: 'fix', owner: 'o', dueAt: 85 * D, kind: 'corrective', closedAt: 90 * D }], review: { before: { total: 10, affected: 5, evidence: 'e' }, after: { total: 10, affected: 1, evidence: 'e' }, at: 95 * D, by: 'a' } },
];
const ids = (q: Parameters<typeof filterCapaCases>[1], at = now) => filterCapaCases(cases, q, at).map((c) => c.id).join(',');
ok('all keeps every case in order', ids('all') === 'awaiting-overdue,awaiting-fresh,reviewed');
ok('awaiting is unreviewed only', ids('awaiting') === 'awaiting-overdue,awaiting-fresh');
ok('overdue needs an open action past due; closed late actions do not count', ids('overdue') === 'awaiting-overdue');
ok('reviewed is reviewed only', ids('reviewed') === 'reviewed');
ok('a bad clock invents no overdue cases', ids('overdue', Number.NaN) === '');
ok('no cases, no queue entries', filterCapaCases([], 'awaiting', now).length === 0);
done();
