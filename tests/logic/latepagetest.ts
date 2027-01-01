// The made-up list that opens the public delivery check (#2160): what is drawn on it is what the page's own check finds in it.
import { listGuess, notList, readList, scoreList } from '@/kernel/pastlist';
import { late, LIST, SHEET } from '@/late/practice';
import { ok, done } from './_ok';

ok('it is read as a list of shipments', !notList(SHEET));
const r = readList(SHEET, listGuess(SHEET), {}, Math.floor(Date.UTC(2026, 11, 20) / 864e5));
ok('with no question, trouble or row refused', !r.questions.length && !r.trouble && !r.errors.length && !r.left.length && !r.notDue, JSON.stringify([r.questions, r.trouble, r.errors, r.left]));
const came = LIST.filter((x) => x.delivered != null);
ok('the same shipments are judged, each with the same days late', r.judged.length === came.length && came.every((x) => Math.max(0, r.judged.find((j) => j.ref === x.ref)!.after) === late(x)), JSON.stringify(r.judged.map((j) => [j.ref, j.after])));
ok('the same number came late', scoreList(r.judged).late === LIST.filter(late).length && LIST.filter(late).length === 2);
ok('the one with no date is asked about, not judged', r.open.map((x) => x.ref).join() === LIST.filter((x) => x.delivered == null).map((x) => x.ref).join() && r.open.length === 1);
done();
