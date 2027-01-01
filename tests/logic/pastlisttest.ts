// A company's own shipment list (#1405): late is after the promised day and nothing else, each shipment is counted once, and where the
// file argues against a reading the shipment is left out or the person is asked. Every file here is made up.
import { ok, done } from './_ok';
import { dateOrder, dayOf, held, LEFT_OUT, LIST_MIN, listColumns, listHeadline, listSheet, listTable, overdueByDay, overdueOn, readList, readText, scoreList, type ListAnswers } from '../../src/kernel/pastlist';
import { sampleList } from '../../src/kernel/pastlistsample';

const t = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const TODAY = Date.UTC(2027, 0, 2) / 864e5;
const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const read = (s: string | string[][], answers: ListAnswers = {}, map?: Record<string, string>) => {
  const rows = typeof s === 'string' ? t(s) : s;
  return readList(rows, { ...listColumns(listTable(rows).headers), ...map }, answers, TODAY);
};
const H = 'Shipment|Carrier|Promised date|Delivered on|Status';

// ---- the made-up list gives back its own answers
const now = Date.UTC(2027, 0, 2, 9);
const S = sampleList(now);
const R = read(S.rows);
const of = (ref: string) => { const j = R.judged.find((x) => x.ref === ref); return j ? { late: Math.max(0, j.after) } : R.open.some((x) => x.ref === ref) ? 'open' : R.left.find((x) => x.ref === ref) ? { left: R.left.find((x) => x.ref === ref)!.why } : 'notDue'; };
const wrong = [...S.answers].filter(([ref, a]) => JSON.stringify(of(ref)) !== JSON.stringify(a));
ok('every made-up shipment comes out as it was written', !wrong.length && R.shipments === S.answers.size, JSON.stringify(wrong.slice(0, 4)));
ok('nothing is asked of a list that is plain', !R.questions.length && !held(R), JSON.stringify(R.questions));
const score = scoreList(R.judged);
const late = [...S.answers.values()].filter((a) => typeof a === 'object' && 'late' in a && a.late > 0).length;
ok('the late ones are counted once each', score.late === late && R.folded > 0, `${score.late} ${late} ${R.folded}`);
ok('every shipment is somewhere, once', R.judged.length + R.left.length + R.open.length + R.notDue === R.shipments);
ok('the carrier made late is the one said to be', score.carriers.filter((c) => c.verdict === 'worse').map((c) => c.name).join() === 'Konkan Roadways', JSON.stringify(score.carriers.map((c) => [c.name, c.late, c.cell.n, c.verdict])));
console.log(`     ${readText(R)} ${listHeadline(score)}`);

// ---- late is by the day, in the file's own dates
const times = read(`${H}\nA|X|2026-11-03 10:00|2026-11-03 23:50|\nB|X|2026-11-03T23:30:00Z|2026-11-04T00:10:00+05:30|\nC|X|2026-11-03|2026-11-02|`);
ok('later the same day is not late; the next day is, by one; zones are not worked out', times.judged.map((x) => x.after).join() === '0,1,-1', JSON.stringify(times.judged));
ok('dates are read as written', [dayOf('14-Aug-2026', 'dmy'), dayOf('14 August 26', 'dmy'), dayOf('Aug 14, 2026', 'dmy'), dayOf('14/08/2026 6:30 PM', 'dmy'), dayOf('08/14/2026', 'mdy'), dayOf('2026/08/14', 'dmy'), dayOf('46248', 'dmy')].every((d) => d === day('2026-08-14')));
ok('what is no date is none', [dayOf('31/02/2026', 'dmy'), dayOf('soon', 'dmy'), dayOf('12', 'dmy'), dayOf('14/08/2026', 'mdy')].every((d) => d === undefined));

// ---- 03/04: settled by another date, or asked
ok('a day above 12 settles the order', dateOrder(['03/04/2026', '25/04/2026']).order === 'dmy' && dateOrder(['03/04/2026', '04/25/2026']).order === 'mdy' && dateOrder(['2026-04-03']).order === 'dmy');
const two = `${H}\nA|X|03/04/2026|05/04/2026|\nB|X|07/04/2026|07/04/2026|`;
const asked = read(two);
ok('when nothing settles it the person is asked, with a date of their own, and no figure is shown', held(asked) && asked.questions[0].id === 'order' && asked.questions[0].answers.map((a) => a[1]).join() === '3 Apr 2026,4 Mar 2026', JSON.stringify(asked.questions));
ok('and the answer is used', !held(read(two, { order: 'mdy' })) && read(two, { order: 'mdy' }).judged[0].promised === day('2026-03-04') && read(two, { order: 'dmy' }).judged[0].after === 2);
ok('both ways round in one file is asked too', held(read(`${H}\nA|X|25/04/2026|04/26/2026|`)));
const mangled = read(`${H}\n${[1, 2, 3].map((n) => `A${n}|X|2026-0${n + 3}-05|2026-0${n + 3}-06|`).join('\n')}\n${[14, 15, 16].map((n) => `B${n}|X|05/${n}/2026|05/${n}/2026|`).join('\n')}`);
ok('dates a spreadsheet program has half changed stop it', held(mangled) && /likely swapped/.test(mangled.trouble!), mangled.trouble);

// ---- no delivery date is not late
const open = read(`${H}\nA|X|2026-11-03||\nB|X|2026-11-20|2026-11-20|\nC|X|2026-12-30||\nD|X|2026-11-04|pending|`);
ok('a promised day that has passed with no delivery date is a question, never late', scoreList(open.judged).late === 0 && open.open.map((x) => x.ref).join() === 'A,D' && open.notDue === 1, JSON.stringify(open));

// ---- what the file argues against
const against = read(`Shipment|Picked up|Promised date|Delivered on|Status\nA|2026-11-05|2026-11-03|2026-11-04|Delivered\nB||2026-11-03|2026-11-09|Cancelled\nC||2026-11-03|2026-11-09|In transit\nD||2026-11-03|2027-11-04|Delivered\nE||2025-11-03|2026-11-04|Delivered\nF|||2026-11-04|Delivered\nG||2026-11-03|soonish|\nH||2026-11-03|2026-11-09|Delivered, POD pending\nI||2026-11-03|2026-11-09|Returned to origin`);
ok('each is left out with its reason, and none is called late', against.left.map((x) => `${x.ref}:${x.why}`).join() === 'A:beforePickup,B:cancelled,C:onTheWay,D:future,E:far,F:noPromise,G:unreadable,I:returned' && against.judged.map((x) => x.ref).join() === 'H', JSON.stringify(against.left));
ok('every reason has its words', Object.values(LEFT_OUT).every((x) => x.length > 8));

// ---- many rows for one shipment
const items = read(`${H}\n${'A|X|2026-11-03|2026-11-09|Delivered\n'.repeat(5)}a |X|03-Nov-2026|09-Nov-2026|Delivered\nB|X|2026-11-03|2026-11-03|Delivered`);
ok('five lines of one late shipment are one', items.shipments === 2 && scoreList(items.judged).late === 1 && items.folded === 5 && !items.questions.length);
// one shipment in parts has arrived when its last part has
const part = (x: string) => read(`${H}\n${x}\nZ|X|2026-11-28|2026-11-28|`);
ok('parts on different days are one shipment, judged by the last, and nothing is asked', part('A|X|2026-11-03|2026-11-02|\nA|X|2026-11-03|2026-11-06|').judged.find((x) => x.ref === 'A')?.after === 3 && part('A|X|2026-11-03|2026-11-02|\nA|X|2026-11-03|2026-11-06|').shipments === 2 && !part('A|X|2026-11-03|2026-11-02|\nA|X|2026-11-03|2026-11-06|').questions.length);
ok('legs are judged by the last leg', part('A|X|2026-11-03|2026-11-05|\nA|Y|2026-11-10|2026-11-09|').judged.find((x) => x.ref === 'A')?.after === -1);
ok('a part that has not come keeps the whole from being called in', part('A|X|2026-11-03|2026-11-05|\nA|X|2026-11-03||').open[0]?.ref === 'A');
ok('a cancelled part is no part; a returned one takes the shipment out', part('A|X|2026-11-03|2026-11-03|Delivered\nA|X|2026-11-03||Cancelled').judged.length === 2 && part('A|X|2026-11-03|2026-11-09|Delivered\nA|X|2026-11-03|2026-11-20|RTO').left[0]?.why === 'returned');
ok('two carriers on one shipment leave it with neither', part('A|X|2026-11-03|2026-11-05|\nA|Y|2026-11-10|2026-11-09|').judged.find((x) => x.ref === 'A')?.carrier === '');
// a container's number used again is not one shipment
const again = `${H}\nC1|X|2026-06-03|2026-06-05|\nC1|X|2026-11-10|2026-11-10|\nB|X|2026-11-03|2026-11-03|`;
ok('one reference months apart is left out and asked about, without holding the rest', !held(read(again)) && read(again).questions[0]?.id === 'rows' && read(again).judged.length === 1 && read(again).left[0].why === 'repeated');
ok('separate shipments are judged each, and the same row twice still counts once', read(`${again}\nC1|X|2026-06-03|2026-06-05|`, { rows: 'separate' }).judged.map((x) => x.after).join() === '2,0,0');
ok('not sure leaves them out', read(again, { rows: 'unsure' }).judged.length === 1);

// ---- is it a promise
const eta = `Shipment|ETA|Delivered on\nA|2026-11-03|2026-11-09`;
ok('an ETA is asked about, and nothing is shown until it is said to be the promise', held(read(eta)) && read(eta).questions[0].id === 'promise' && !held(read(eta, { promise: 'first' })) && held(read(eta, { promise: 'latest' })) && !!read(eta, { promise: 'unsure' }).questions[0].stuck);
const same = `${H}\n${Array.from({ length: 12 }, (_, i) => `A${i}|X|2026-11-${10 + i}|2026-11-${i < 8 ? 10 + i : 12 + i}|`).join('\n')}`;
ok('so is a promise met to the day on most rows', held(read(same)) && /8 of 12 shipments/.test(read(same).questions[0].why), JSON.stringify(read(same).questions));
ok('a promise by its own name comes before an estimate', listColumns(['Ref', 'ETA', 'Promised date', 'Delivery date']).promised === 'Promised date' && listColumns(['Ref', 'ETA', 'Promised date', 'Delivery date']).delivered === 'Delivery date');
ok('"Delivery date" beside an actual one is the promise', listColumns(['Ref', 'Delivery date', 'Actual delivery date']).promised === 'Delivery date');

// ---- groups: too few is said, and chance is not called a difference
const many = (carrier: string, n: number, lateN: number) => Array.from({ length: n }, (_, i) => `${carrier}${i}|${carrier}|2026-11-10|2026-11-${i < lateN ? 12 : 10 - (i % 3)}|`).join('\n');
const g = scoreList(read(`${H}\n${many('P', 60, 6)}\n${many('Q', 60, 9)}\n${many('R', LIST_MIN - 1, 25)}`).judged).carriers;
ok('below the least number nothing is compared, however late', g.find((x) => x.name === 'R')!.verdict === 'few');
const g2 = scoreList(read(`${H}\n${many('P', 60, 6)}\n${many('Q', 60, 9)}`).judged).carriers;
ok('a small difference is not called one', g2.every((x) => x.verdict === 'unclear'), JSON.stringify(g2));

// ---- any past day
const js = read(`${H}\nA|X|2026-11-03|2026-11-06|\nB|X|2026-11-04|2026-11-05|\nC|X|2026-11-03|2026-11-03|`).judged;
ok('past its promised day and not there: after the one and before the other', ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].map((d) => overdueOn(js, day(d)).map((x) => x.ref).join('')).join() === ',A,A,');
const by = overdueByDay(R.judged)!;
ok('the count for each day is the list for that day', by.counts.every((n, i) => n === overdueOn(R.judged, by.from + i).length) && Math.max(...by.counts) > 0);
ok('no list, no days', overdueByDay([]) === null);

// ---- finding the table
ok('titles above the headings are passed over', listTable(t(`Report for November\n\n${H}\nA|X|2026-11-03|2026-11-03|`)).records.length === 1);
ok('the sheet that holds the list is read', listSheet([{ name: 'Notes', rows: t('About|This\nx|y\nz|q\nw|e') }, { name: 'Data', rows: t(`${H}\nA|X|2026-11-03|2026-11-03|`) }])!.name === 'Data');
ok('a missing column is named', /Missing columns: Actual delivery date/.test(read('Shipment|Promised date\nA|2026-11-03').errors[0].msg));
ok('words: one, none and nothing', listHeadline(scoreList([])) === 'No shipment in this list could be judged.' && listHeadline(scoreList(read(`${H}\nA|X|2026-11-03|2026-11-09|`).judged)) === 'The one shipment that could be judged arrived 6 days after the promised day.' && /arrived by the promised day/.test(listHeadline(scoreList(read(`${H}\nA|X|2026-11-03|2026-11-03|`).judged))));
done();
