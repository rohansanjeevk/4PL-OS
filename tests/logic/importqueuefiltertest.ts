// The Files brought in queue filter (#2002): needs attention and nothing refused partition the list by
// the same refused count each row states; practice files are the made-up samples, refused rows or not.
import { ok, done } from './_ok';
import { filterImports, type ImportQueue } from '../../src/kernel/datafeeds';

const file = (id: string, refused: number, practice?: boolean) => ({ id, refused, practice });
const rows = [file('clean', 0), file('refused', 3), file('sample', 0, true), file('sample-refused', 2, true)];
const ids = (q: ImportQueue) => filterImports(rows, q).map((r) => r.id).join(',');

ok('all files shows every file', ids('all') === 'clean,refused,sample,sample-refused');
ok('needs attention is the files with rows refused', ids('attention') === 'refused,sample-refused');
ok('nothing refused is the files with no refusals', ids('clean') === 'clean,sample');
ok('needs attention and nothing refused partition the list', filterImports(rows, 'attention').length + filterImports(rows, 'clean').length === rows.length);
ok('practice files are the made-up samples, refused rows or not', ids('practice') === 'sample,sample-refused');
ok('a file with no practice mark is never in the practice queue', !filterImports(rows, 'practice').some((r) => r.id === 'clean' || r.id === 'refused'));
ok('a list with no refusals has an empty needs-attention queue', filterImports([file('a', 0)], 'attention').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'clean', 'practice', 'all'] as const).every((q) => filterImports([], q).length === 0));
done();
