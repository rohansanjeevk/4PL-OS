// Contract reader terms queue filter (#2084): money is a base rate or a charge, free time is
// demurrage, detention or storage, and who, where and when is the carrier, lane, ports and validity;
// the three queues partition the terms, by the same kind each row states.
import { ok, done } from './_ok';
import { filterTerms, type TermKind } from '../../src/kernel/contract';

const r = (id: string, kind: TermKind) => ({ id, kind });
const rows = [r('a', 'base'), r('b', 'charge'), r('c', 'demurrage'), r('d', 'detention'), r('e', 'storage'), r('f', 'carrier'), r('g', 'lane'), r('h', 'pol'), r('i', 'pod'), r('j', 'validity')];
const ids = (q: Parameters<typeof filterTerms>[1]) => filterTerms(rows, q).map((x) => x.id).join();

ok('all keeps every term in order', ids('all') === 'a,b,c,d,e,f,g,h,i,j');
ok('money is base rates and charges only', ids('money') === 'a,b');
ok('free time is demurrage, detention and storage only', ids('freetime') === 'c,d,e');
ok('who, where and when is carrier, lane, ports and validity only', ids('parties') === 'f,g,h,i,j');
ok('the three queues partition the terms', filterTerms(rows, 'money').length + filterTerms(rows, 'freetime').length + filterTerms(rows, 'parties').length === rows.length);
ok('no term sits in two queues', (['money', 'freetime', 'parties'] as const).every((q, i, qs) => filterTerms(rows, q).every((x) => qs.every((o, j) => j === i || !filterTerms(rows, o).includes(x)))));
ok('a reading with no money terms has an empty money queue', filterTerms(rows.filter((x) => x.kind === 'carrier'), 'money').length === 0);
ok('an empty list stays empty in every queue', (['money', 'freetime', 'parties', 'all'] as const).every((q) => filterTerms([], q).length === 0));
done();
