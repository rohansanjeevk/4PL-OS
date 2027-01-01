// News to check leads queue filter (#2044): several sources is more than one signal, one source is
// exactly one, noted is a lead carrying the free model's line, by the same facts each lead row states;
// several and one partition the leads.
import { ok, done } from './_ok';
import { filterLeads, type LeadQueue } from '../../src/kernel/worldnews';

const row = (id: string, sources: number, note?: string) => ({ id, story: { signals: Array.from({ length: sources }, () => ({})) }, ...(note ? { note } : {}) });
const rows = [row('a', 3), row('b', 1), row('c', 2, 'kept'), row('d', 1, 'kept')];
const ids = (q: LeadQueue) => filterLeads(rows, q).map((x) => x.id);

ok('all keeps every lead in order', ids('all').join() === 'a,b,c,d');
ok('several sources is more than one signal', ids('several').join() === 'a,c');
ok('one source is exactly one signal', ids('one').join() === 'b,d');
ok('noted is a lead carrying a free-model note', ids('noted').join() === 'c,d');
ok('several and one partition the leads', ids('several').length + ids('one').length === rows.length);
ok('a noted single-source lead is never in the several queue', !ids('several').includes('d'));
ok('an empty list stays empty in every queue', (['several', 'one', 'noted', 'all'] as const).every((q) => filterLeads([], q).length === 0));
done();
