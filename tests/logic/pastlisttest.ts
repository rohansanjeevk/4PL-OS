// A company's own shipment list (#1405): late is after the promised day and nothing else, each shipment is counted once, and where the
// file argues against a reading the shipment is left out or the person is asked. Every file here is made up.
import { ok, done } from './_ok';
import { dateOrder, dayOf, held, LEFT_OUT, LIST_MIN, listColumns, listGuess, listHeadline, notList, listSheet, listTable, LIST_FIELDS, otherDay, otherPromise, overdueByDay, overdueOn, readList, readText, scoreList, type ListAnswers } from '../../src/kernel/pastlist';
import { sampleList } from '../../src/kernel/pastlistsample';

const t = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const TODAY = Date.UTC(2027, 0, 2) / 864e5;
const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 864e5;
const read = (s: string | string[][], answers: ListAnswers = {}, map?: Record<string, string>) => {
  const rows = typeof s === 'string' ? t(s) : s;
  return readList(rows, { ...listGuess(rows), ...map }, answers, TODAY);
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
ok('two carriers on one shipment leave it with neither', part('A|X|2026-11-03|2026-11-05|\nA|Y|2026-11-03|2026-11-09|').judged.find((x) => x.ref === 'A')?.carrier === '');
ok('a part that has not come keeps the whole from being called in', part('A|X|2026-11-03|2026-11-05|\nA|X|2026-11-03||').open[0]?.ref === 'A');
ok('a cancelled part is no part; a returned one takes the shipment out', part('A|X|2026-11-03|2026-11-03|Delivered\nA|X|2026-11-03||Cancelled').judged.length === 2 && part('A|X|2026-11-03|2026-11-09|Delivered\nA|X|2026-11-03|2026-11-20|RTO').left[0]?.why === 'returned');
// one reference with different promised days: four weekly deliveries on one order, or legs. Only the person knows, and it is never an all-clear
const weekly = `${H}\nPO7|X|2026-11-03|2026-11-06|\nPO7|X|2026-11-10|2026-11-10|\nPO7|X|2026-11-17|2026-11-20|\nPO7|X|2026-11-24|2026-11-24|\nB|X|2026-11-03|2026-11-03|`;
ok('different promised days under one reference are asked about, and hold the figure when they are much of the list', held(read(weekly)) && read(weekly).questions[0].id === 'rows' && read(weekly).left[0].why === 'repeated');
ok('separate deliveries are judged each', read(weekly, { rows: 'separate' }).judged.map((x) => x.after).join() === '3,0,3,0,0' && !held(read(weekly, { rows: 'separate' })));
ok('as legs they are one, judged by the last', read(weekly, { rows: 'one' }).judged.map((x) => x.after).join() === '0,0');
ok('not sure leaves them out', read(weekly, { rows: 'unsure' }).judged.length === 1 && !held(read(weekly, { rows: 'unsure' })));
ok('among many shipments the rest is answered meanwhile', !held(read(`${weekly}\n${Array.from({ length: 30 }, (_, i) => `N${i}|X|2026-11-10|2026-11-09|`).join('\n')}`)));
ok('what was promised together is one delivery even then', read(`${weekly}\nPO7|X|2026-11-03|2026-11-05|`, { rows: 'separate' }).judged.map((x) => x.after).join() === '3,0,3,0,0');
ok('a number used again months later is asked about too', read(`${H}\nC1|X||2026-06-05|\nC1|X|2026-11-10|2026-11-10|`).questions.some((q) => q.id === 'rows'));

// ---- is it a promise
const eta = `Shipment|ETA|Delivered on\nA|2026-11-03|2026-11-09`;
ok('an ETA is asked about, and nothing is shown until it is said to be the promise', held(read(eta)) && read(eta).questions[0].id === 'promise' && !held(read(eta, { promise: 'first' })) && held(read(eta, { promise: 'latest' })) && !!read(eta, { promise: 'unsure' }).questions[0].stuck);
const same = `${H}\n${Array.from({ length: 12 }, (_, i) => `A${i}|X|2026-11-${10 + i}|2026-11-${i < 8 ? 10 + i : 12 + i}|`).join('\n')}`;
ok('a promise met to the day on most rows is a note beside the figure, and never a stop', !held(read(same)) && /8 of 12 shipments.*more shipments were late than this shows/.test(read(same).questions[0].why) && !held(read(same, { promise: 'unsure' })) && held(read(same, { promise: 'latest' })));
ok('a promise under an estimate’s name that says it is the first one is no estimate', !read('Ref|Original ETA|Delivered on\nA|2026-11-03|2026-11-09').questions.length);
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

// ---- what a row says of itself, whatever the columns are called and whichever are chosen
const R0 = 'Consignment No|Fleet partner|Agreed delivery|POD date and time|parcel_state|Driver note';
const say = (state: string, note = '') => read(`${R0}\nA|X|2026-11-03|2026-11-09|${state}|${note}\nB|X|2026-11-03|2026-11-03|Delivered|`);
for (const [state, note, why] of [['RTO', '', 'returned'], ['RTD', '', 'returned'], ['Returned', '', 'returned'], ['returned_to_hub', '', 'returned'], ['Refused by consignee', '', 'returned'], ['CNL', '', 'cancelled'], ['Cancelled', '', 'cancelled'], ['RTO delivered', '', 'returned'], ['Delivered to shipper', '', 'returned'], ['Returned', 'Delivered back at Pune', 'returned']] as const)
  ok(`"${state}${note && `, ${note}`}" is left out`, say(state, note).left[0]?.why === why && say(state, note).judged.length === 1, JSON.stringify(say(state, note).left));
for (const [state, note] of [['Delivered', 'not returned'], ['Delivered', 'RTO charges paid'], ['Delivered', 'no cancellation'], ['DLVD', '']])
  ok(`"${state}, ${note}" is not`, say(state, note).judged.length === 2, JSON.stringify(say(state, note)));
for (const [head, yes, no] of [['Returned?', 'Y', 'N'], ['RTO', '1', '0'], ['RTO date', '2026-11-12', ''], ['Is cancelled', 'TRUE', 'FALSE']]) {
  const x = read(`LR|Promised dt|Reached|${head}\nA|2026-11-03|2026-11-09|${yes}\nB|2026-11-03|2026-11-09|${no}`);
  ok(`a column "${head}" is believed`, x.left.map((y) => y.ref).join() === 'A' && x.judged.length === 1 && !x.notes.length, JSON.stringify(x));
}
ok('with nothing about status in the file, that is said', /no status column, so returned or cancelled shipments may be counted/.test(read('LR|Promised dt|Reached\nA|2026-11-03|2026-11-09').notes[0]));
ok('a status nobody knows is named', /“C7” \(1\)/.test(read('LR|Promised dt|Reached|Shipment status\nA|2026-11-03|2026-11-09|C7\nB|2026-11-03|2026-11-09|Delivered').notes[0] ?? ''));

// every choice of every column, for each of the examples: a row that says it came back or was called off is never counted, nor is a total
const examples: [string, string, string][] = [
  ['own names', `${R0}\nA|X|2026-11-03|2026-11-09|RTO|\nB|X|2026-11-03|2026-11-05|Delivered|\nC|X|2026-11-04|2026-11-12|Delivered|\nTotal|||||\nSub total||2026-11-03|2026-11-09||`, 'A'],
  ['a yes or no', 'LR No|Transporter|Due at destination|Actual|Returned?\nA|X|03-Nov-2026|09-Nov-2026|Y\nB|X|03-Nov-2026|04-Nov-2026|N\nGrand Total||||', 'A'],
  ['two rows of headings', 'Shipment||Delivery||Outcome\nNo|Courier partner|Promised|Actual|Remark\nA|X|2026-11-03|2026-11-09|Cancelled by client\nB|X|2026-11-03|2026-11-05|ok', 'A'],
];
for (const [name, text, never] of examples) {
  const rows = t(text);
  const { headers, records } = listTable(rows);
  const bad = new Set(records.filter(({ r }) => never.split(',').includes(Object.values(r)[0]) || /total/i.test(Object.values(r)[0])).map((x) => x.row));
  const auto = listGuess(rows);
  const found = readList(rows, auto, {}, TODAY);
  ok(`${name}: read with nothing asked`, !!auto.ref && !!auto.promised && !!auto.delivered && !notList(rows) && scoreList(found.judged).late === (name === 'own names' ? 2 : 1), JSON.stringify([auto, found.judged, found.left]));
  const any = ['', ...headers.filter(Boolean)];
  let ways = 0;
  const wrongWays: string[] = [];
  for (const ref of any) for (const promised of any) for (const delivered of any) for (const status of any) {
    const r = readList(rows, { ...auto, ref, promised, delivered, status }, { promise: 'first', order: 'dmy', rows: 'separate' }, TODAY);
    ways++;
    if (r.judged.some((x) => x.rows.some((n) => bad.has(n)))) wrongWays.push(JSON.stringify({ ref, promised, delivered, status }));
  }
  ok(`${name}: and no choice of columns counts one that came back`, ways > 100 && !wrongWays.length, `${wrongWays.length} of ${ways}: ${wrongWays.slice(0, 2).join(' ')}`);
}

// ---- a status wins over a remark, and what comes back on an ordinary delivery is no return
const twenty = (head: string, late: string, rest = late, status = true) => `LR|Transporter|Promised date|Delivered on${status ? '|Status' : ''}|${head}\n${Array.from({ length: 20 }, (_, i) => `L${i}|X|2026-11-10|2026-11-${i < 6 ? 13 : 9 - (i % 2)}${status ? '|Delivered' : ''}|${i < 6 ? late : rest}`).join('\n')}`;
for (const [name, head, late, rest] of [
  ['the empty container', 'Remark', 'Empty container returned', ''], ['pallets, in the remark', 'Remark', 'Delivered, pallets returned', ''], ['a slot', 'Remark', 'First slot cancelled, redelivered', ''], ['a count of crates', 'Returned Crates', '4', '0'],
  ['the signed papers', 'POD Returned', 'Yes', 'Yes'], ['the empty box’s day', 'Empty Return Date', '2026-11-15', '2026-11-15'], ['documents', 'Documents returned?', 'Y', 'Y'], ['a container’s day', 'Container return date', '2026-11-15', ''], ['POD status', 'POD status', 'Returned', 'Returned'],
] as const)
  for (const status of [true, false]) {
    const x = read(twenty(head, late, rest, status));
    const s = scoreList(x.judged);
    ok(`${name}${status ? '' : ', with no status'}: all 20 are judged and 6 are late`, s.judged === 20 && s.late === 6 && !x.questions.some((q) => q.id === 'returns'), `${s.late} of ${s.judged} ${JSON.stringify(x.left.slice(0, 1))} ${JSON.stringify(x.questions.map((q) => q.why))}`);
  }
const sentBack = twenty('Remark', 'Customer refused, sent back', '');
ok('delivered by its status and sent back by its remark: judged, listed and asked', scoreList(read(sentBack).judged).late === 6 && read(sentBack).questions.find((q) => q.id === 'returns')?.list?.length === 6 && !held(read(sentBack)) && /^6 shipments marked delivered also mention a return/.test(read(sentBack).questions.find((q) => q.id === 'returns')!.why), JSON.stringify(read(sentBack).questions));
const yes = read(sentBack, { returns: 'yes' });
ok('left out when the person says so, and "none" is not said without them', yes.judged.length === 14 && listHeadline(scoreList(yes.judged), yes.left) === 'None of the 14 shipments judged arrived after the promised day. 6 that did were left out: 6 marked returned or refused.', listHeadline(scoreList(yes.judged), yes.left));
ok('a remark decides where nothing says it arrived', read('LR|Promised date|Delivered on|Remark\nA|2026-11-03||Refused by customer\nB|2026-11-20|2026-11-20|').left[0]?.why === 'returned');
ok('a return day or a count of pieces is asked about, and decides nothing', ['Returned qty|3', 'Returned|3'].every((x) => { const [h, v] = x.split('|'); const y = read(`LR|Promised date|Delivered on|${h}\nA|2026-11-03|2026-11-09|${v}\nB|2026-11-03|2026-11-03|0\nC|2026-11-03|2026-11-03|0`); return y.judged.length === 3 && y.questions[0]?.id === 'returns'; }));

// the class: whatever words leave rows out, no choice of columns says "none" while a late one is among them, unless it says how many
for (const [head, late] of [['Remark', 'RTO'], ['Remark', 'Returned to origin'], ['State of parcel', 'Returned'], ['State of parcel', 'In transit'], ['Returned?', 'Y'], ['Remark', 'Cancelled by client'], ['Cancelled', 'Yes']] as const)
  for (const status of [true, false]) {
    const rows = t(twenty(head, late, '', status));
    const { headers } = listTable(rows);
    const auto = listGuess(rows);
    const bad: string[] = [];
    for (const k of ['ref', 'promised', 'delivered', 'status', 'carrier'])
      for (const h of ['', ...headers]) {
        const r = readList(rows, { ...auto, [k]: h }, { promise: 'first', rows: 'separate' }, TODAY);
        const s = scoreList(r.judged);
        const gone = r.left.filter((x) => x.late).length;
        const line = listHeadline(s, r.left);
        if (!s.late && gone && !line.includes(` ${gone} that `)) bad.push(`${k}=${h}: ${line}`);
      }
    ok(`"${head}: ${late}"${status ? '' : ', no status'}: none is never said alone`, !bad.length, bad.slice(0, 2).join(' | '));
  }

// ---- late ones left out for their words are said beside the count, and not only when it is none
const marked = read(`LR|Promised date|Delivered on|Status\n${Array.from({ length: 20 }, (_, i) => `L${i}|2026-11-10|2026-11-${i < 6 ? 13 : 9}|${i < 5 ? 'Returned' : 'Delivered'}`).join('\n')}`);
ok('one late and five left out for a word: both are in the headline', listHeadline(scoreList(marked.judged), marked.left) === '1 of 15 shipments arrived after the promised day. 5 more that did were left out: 5 marked returned or refused.', listHeadline(scoreList(marked.judged), marked.left));
const row = (status: string, remark: string, more = '', v = '') => read(`LR|Promised date|Delivered on|Status|Remark${more && `|${more}`}\nA|2026-11-03|2026-11-09|${status}|${remark}${more && `|${v}`}\nB|2026-11-03|2026-11-03|Delivered|${more && '|'}\nC|2026-11-03|2026-11-03|Delivered|${more && '|'}`);
const asks = (x: ReturnType<typeof read>) => x.judged.length === 3 && x.questions.some((q) => q.id === 'returns');
ok('"POD received" has arrived, whatever the remark says', ['POD received', 'POD recd', 'POD uploaded'].every((x) => asks(row(x, 'Returned to origin'))));
ok('so it has when only the POD column says so', (() => { const x = read('LR|Promised date|Delivered on|POD status|Remark\nA|2026-11-03||Received|Returned to origin\nB|2026-11-20|2026-11-20|Received|'); return !x.left.length && x.open[0]?.ref === 'A'; })());
ok('part of a load is a question, in the status or the remark', ['2 cartons damaged and returned', '1 pc rejected', 'Partially returned', '3 boxes refused by customer'].every((x) => asks(row('Delivered', x)) && asks(row(x, ''))), JSON.stringify(row('1 pc rejected', '').left));
ok('pallets refused, or sent back to the shipper, are the load: asked about', ['Load of 20 pallets refused', 'Pallets refused by consignee', '20 pallets returned to shipper', 'Returned 4 crates to shipper', 'Pallets rejected'].every((x) => asks(row('Delivered', x))));
ok('pallets that came back are packaging, and empties and papers stay as they are', ['20 pallets returned', 'Returned all pallets', 'Empty container returned to shipper', 'POD returned to shipper', 'Empty pallets returned'].every((x) => { const y = row('Delivered', x); return y.judged.length === 3 && !y.questions.length; }));
ok('a POD column that says "POD received" has it arrived too', (() => { const x = read('LR|Promised date|Delivered on|POD status|Remarks\nA|2026-11-03|2026-11-09|POD received|Returned to origin\nB|2026-11-20|2026-11-20|POD received|\nC|2026-11-20|2026-11-20|POD received|'); return x.judged.length === 3 && x.questions[0]?.id === 'returns'; })());
ok('all of it is a return', row('All 10 cartons returned', '').left[0]?.why === 'returned');
ok('"Returned?" that says no is believed', ['N', 'No', 'FALSE', '0'].every((v) => { const x = row('Delivered', 'goods returned earlier, redelivered', 'Returned?', v); return x.judged.length === 3 && !x.questions.length; }));

// ---- headings
for (const h of ['Promised dt', 'Promise date', 'Agreed delivery', 'Due at destination', 'Committed Delivery Dt', 'SLA date', 'PromisedDate'])
  ok(`"${h}" is a promise`, listGuess(t(`LR|${h}|Delivered on\nA|2026-11-03|2026-11-09`)).promised === h);
for (const h of ['POD date and time', 'Actual', 'Reached', 'Actual delivery dt', 'Reached at destination', 'Delivery date'])
  ok(`"${h}" is an arrival`, listGuess(t(`LR|Promised date|${h}\nA|2026-11-03|2026-11-09`)).delivered === h);
for (const h of ['Consignment no.', 'Trip', 'Waybill', 'Docket #']) ok(`"${h}" is a reference`, listGuess(t(`${h}|Promised date|Delivered on\nA1|2026-11-03|2026-11-09`)).ref === h);
for (const h of ['Courier partner', 'Fleet partner', 'Transport company']) ok(`"${h}" is a carrier`, listGuess(t(`LR|${h}|Promised date|Delivered on\nA|X|2026-11-03|2026-11-09`)).carrier === h);
ok('"Delivered: yes" is no date, and a state with Maharashtra in it no status', listGuess(t('LR|State|Delivered|Promised date|Delivery date\nA|Maharashtra|Yes|2026-11-03|2026-11-09')).delivered === 'Delivery date' && !listGuess(t('LR|State|Promised date|Delivery date\nA|Maharashtra|2026-11-03|2026-11-09')).status);

// ---- what is no list of shipments
ok('a tracking history is called one', notList(t('Shipment|Event|Planned date|Actual date\nA|Picked up|2026-11-03|2026-11-03\nA|Delivered|2026-11-05|2026-11-06\nB|Picked up|2026-11-03|2026-11-03\nB|Delivered|2026-11-05|2026-11-05'))?.looksLike === 'a tracking history');
ok('a list of bills is called one', notList(t('Bill No|Transporter|Bill Date|Amount\nA|X|2026-11-03|500'))?.looksLike === 'a list of bills');
ok('a list of bills with a due date and a received date is one too', notList(t('Bill No|Vendor|Due date|Received on|Amount\nA|X|2026-11-03|2026-11-09|500'))?.looksLike === 'a list of bills' && notList(t('Vendor|Bill date|Due date|Received on|Bill amount\nX|2026-11-01|2026-11-03|2026-11-09|500'))?.looksLike === 'a list of bills' && !notList(t('Invoice No|Promised delivery|Delivered on|Invoice amount\nA|2026-11-03|2026-11-09|500')));
ok('a list of goods in stock is called one, with some of the columns there too', notList(t('SKU|Warehouse|Stock on hand|Expiry date\nA|X|40|2027-11-03'))?.looksLike === 'a list of goods in stock' && notList(t('Item code|On hand|Due date|Received on\nA|40|2026-11-03|2026-11-09'))?.looksLike === 'a list of goods in stock' && !notList(t('LR No|SKU|Promised date|Delivered on\nA|X|2026-11-03|2026-11-09')));
ok('a file with no dates is no list', /None of its columns holds dates/.test(notList(t('Name|City\nRavi|Pune'))?.why ?? ''));
ok('a list with odd headings is not turned away', !notList(t('LR|Alpha|Beta\nA|2026-11-03|2026-11-09')));

// ---- the middle
const late_ = (...d: number[]) => scoreList(d.map((n, i) => ({ ref: `M${i}`, rows: [i], carrier: '', origin: '', destination: '', promised: 100, delivered: 100 + n, after: n })));
ok('the middle of an even count is halfway', late_(1, 1, 2, 9).middle === 1.5 && /half of them by 2 days or more/.test(listHeadline(late_(1, 1, 2, 9))));
ok('where the middle is the least, it is said another way', /most by 1 day\.$/.test(listHeadline(late_(1, 1, 1, 9))) && /half of them by 3 days or more/.test(listHeadline(late_(1, 3, 9))));
// ---- the delivery column that is no delivery (#2160): "None was late" must not come from the day it was sent
const arrives = ['Delivered', 'Delivered on', 'Delivery date', 'Delivery Dt', 'Date of delivery', 'Dispatched / delivered on', 'Dispatch/Delivery Date', 'Booked & delivered', 'Picked up or delivered', 'Shipped - Delivered', 'Delivery date (order)', 'Order delivery date', 'Order delivered on', 'Invoice delivered date', 'Shipment delivery date', 'Shipment delivered', 'LR delivery date', 'Load delivered at', 'POD date', 'Booking POD date', 'Actual arrival', 'Planned / actual delivery', 'Actual delivery date (scheduled slot)', 'Arrived on', 'Reached', 'Unloaded', 'Received on', 'Goods received date', 'ATA', 'Order Delivery', 'Actual date', 'Date', 'Column 7', 'dispatchDeliveredOn', 'Shipped Goods Received On', 'Handed over to customer'];
const caught = arrives.filter((h) => otherDay(h));
ok('a heading that means arrival passes, also beside another day', !caught.length, caught.join(' | '));
const sent = ['Dispatch Date', 'Dispatched on', 'Despatch dt', 'Disp Dt', 'Sent on', 'Date sent', 'Booked', 'Booking date', 'Shipped', 'Ship date', 'Shipping date', 'Shipment date', 'LR Date', 'Picked up', 'Pickup date', 'Pick-up date', 'Loaded on', 'Loading date', 'Invoice date', 'Invoiced on', 'Bill date', 'Created on', 'Created at', 'Order date', 'Ordered on', 'PO date', 'Order received on', 'Booking received on', 'Shipped on', 'Dispatch / loading date', 'Delivery order date', 'Delivery booked on', 'Delivery dispatch date', 'Out for delivery', 'Promised delivery date', 'Expected delivery', 'ETA', 'Planned delivery date', 'Delivery due date', 'RTO date', 'dispatchDate', 'pickup_date'];
const missed = sent.filter((h) => !otherDay(h));
ok('a heading that means sent, booked, billed or planned is held', !missed.length, missed.join(' | '));
ok('every name we take for the delivery date ourselves passes', LIST_FIELDS.find((f) => f.key === 'delivered')!.aliases!.every((h) => !otherDay(h)), LIST_FIELDS.find((f) => f.key === 'delivered')!.aliases!.filter((h) => otherDay(h)).join());
const noDate = `Shipment|Carrier|Dispatch Date|Promised date\n${Array.from({ length: 50 }, (_, i) => `S${i}|X|2026-11-${String(1 + (i % 20)).padStart(2, '0')}|2026-11-${String(5 + (i % 20)).padStart(2, '0')}`).join('\n')}`;
const as = { pickup: '', delivered: 'Dispatch Date' };
const q = (a: ListAnswers) => read(noDate, a, as).questions.find((x) => x.id === 'arrived');
ok('the day it was sent is not compared before the person says it is the delivery', held(read(noDate, {}, as)) && /“Dispatch Date” sounds like the day a shipment was booked, picked up or sent/.test(q({})!.why), JSON.stringify(q({})));
ok('no, or not sure, shows no figure and says why', (['no', 'unsure'] as const).every((a) => held(read(noDate, { arrived: a }, as)) && /If your list has no delivery date, it can’t show what came late\./.test(q({ arrived: a })!.stuck!)));
ok('the person has the last word', !held(read(noDate, { arrived: 'yes' }, as)) && read(noDate, { arrived: 'yes' }, as).judged.length === 50);
const both = read(noDate, { arrived: 'yes' }, { pickup: '', delivered: 'Promised date' });
ok('one column for both days is held, whatever is answered', held(both) && /both the promised and the delivery date/.test(both.trouble!), both.trouble);

// ---- and the promised column that is no promise: "late" must not come from comparing with the day it was sent
const promises = ['Promised date', 'Promised', 'Delivery date', 'Delivery', 'Due date', 'Order due date', 'Order promised date', 'Order delivery date', 'PO required date', 'Booking promised date', 'Booked delivery date', 'Booked / promised', 'Dispatch / promised date', 'Promised delivery date (order)', 'LR promised date', 'Shipment due date', 'SLA date', 'TAT date', 'Original delivery date', 'Promised delivered date', 'Agreed delivery', 'Committed delivery', 'Promise Date at Booking', 'Promised at booking', 'Date', 'Column 7', 'promisedDeliveryDt'];
const barred = promises.filter((h) => otherPromise(h));
ok('a heading that means a promise passes, also beside another day', !barred.length, barred.join(' | '));
const estimates = ['ETA', 'EDD', 'Expected delivery date', 'Estimated delivery', 'Revised delivery date', 'Latest ETA', 'Expected arrival'];
ok('an estimate keeps its own question, and is not asked twice', estimates.every((h) => !otherPromise(h) && read(`Ref|${h}|Delivered on\nA|2026-11-03|2026-11-09`, {}, { promised: h }).questions.map((x) => x.id).join() === 'promise'), estimates.filter((h) => otherPromise(h)).join());
const noPromise = ['Dispatch Date', 'Dispatched on', 'Sent on', 'Booking date', 'Booked on', 'Ship date', 'Shipment date', 'LR Date', 'Picked up', 'Loading date', 'Invoice date', 'Invoice due date', 'Bill date', 'Payment due date', 'Created on', 'Order date', 'PO date', 'Delivery order date', 'Delivered on', 'Delivered', 'Actual delivery date', 'Dispatched / delivered on', 'POD date', 'Arrived on', 'Received on', 'ATA', 'Planned dispatch date', 'Promised ship date', 'Scheduled pickup', 'Committed booking date', 'Promised booking date', 'Promise at dispatch', 'RTO date', 'ETD', 'dispatch_date'];
const through = noPromise.filter((h) => !otherPromise(h));
ok('a heading that means sent, booked, billed or delivered is held', !through.length, through.join(' | '));
ok('every name we take for the promised date ourselves passes', LIST_FIELDS.find((f) => f.key === 'promised')!.aliases!.every((h) => !otherPromise(h)), LIST_FIELDS.find((f) => f.key === 'promised')!.aliases!.filter((h) => otherPromise(h)).join());
const noDue = `Shipment|Carrier|Dispatch Date|Delivered on\n${Array.from({ length: 50 }, (_, i) => `S${i}|X|2026-11-${String(1 + (i % 20)).padStart(2, '0')}|2026-11-${String(5 + (i % 20)).padStart(2, '0')}`).join('\n')}`;
const due = (a: ListAnswers) => read(noDue, a, { pickup: '', promised: 'Dispatch Date' });
ok('nobody is called late against the day of dispatch until the person says it was the promise', held(due({})) && due({}).questions.map((x) => x.id).join() === 'due' && /“Dispatch Date” sounds like the day a shipment was booked, picked up or sent, not the day it was promised\./.test(due({}).questions[0].why), JSON.stringify(due({}).questions));
ok('no, or not sure, shows no figure; yes is taken', (['no', 'unsure'] as const).every((a) => held(due({ due: a })) && /can’t show what came late/.test(due({ due: a }).questions[0].stuck!)) && !held(due({ due: 'yes' })) && scoreList(due({ due: 'yes' }).judged).late === 50);

// ---- an e-way bill that was cancelled is about the paper, and not the shipment (#2206)
const paper = (head: string) => read(`Shipment|Promised date|Delivered on|${head}|Status\n${Array.from({ length: 8 }, (_, i) => `P${i}|2026-11-03|2026-11-0${i < 2 ? 9 : 3}|${i === 0 ? 'Yes' : 'No'}|Delivered`).join('\n')}`);
for (const head of ['E-way Bill Cancelled', 'Eway bill cancelled', 'e way bill cancelled?', 'EWB Cancelled']) {
  const x = paper(head);
  ok(`"${head}" leaves no shipment out, and its late one is counted`, x.judged.length === 8 && !x.left.length && scoreList(x.judged).late === 2 && !x.questions.length, JSON.stringify([x.left, x.questions.map((z) => z.why)]));
}
ok('a shipment that was cancelled is still left out', ['Cancelled', 'Shipment cancelled', 'Order Cancelled?'].every((h) => paper(h).left.map((x) => x.why).join() === 'cancelled'), ['Cancelled', 'Shipment cancelled', 'Order Cancelled?'].map((h) => JSON.stringify(paper(h).left)).join());

// ---- "marked delivered" only where something marks it
const mention = (head: string, cell: string) => read(`Shipment|Promised date|Delivered on${head}|Notes\nA|2026-11-03|2026-11-09${cell}|Returned to sender\nB|2026-11-03|2026-11-03${cell}|Returned to sender\n${'CDEF'.split('').map((x) => `${x}|2026-11-03|2026-11-03${cell}|Left with the guard`).join('\n')}`).questions.find((x) => x.id === 'returns')!.why;
ok('with no status column they have a delivery date, and no mark', mention('', '').startsWith('2 shipments with a delivery date also mention a return'), mention('', ''));
ok('with one that says so they are marked delivered', mention('|Status', '|Delivered').startsWith('2 shipments marked delivered also mention a return'), mention('|Status', '|Delivered'));
done();
