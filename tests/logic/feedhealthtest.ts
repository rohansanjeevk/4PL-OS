// #1205: feed health judges each feed by its own history. The false alarms come first: a short history, a weekend, a
// repeat run, a paused feed and a source with no log must raise nothing.
import { ok, done } from './_ok';
import { feedSources, type FeedRun, type FeedSource } from '../../src/kernel/datafeeds';
import { PRACTICE_FEED_IDS, practiceFeedEvents } from '../../src/kernel/practicefeeds';
import { arrivalsOf, countedMs, feedAnswers, feedHealth, feedsToCheck, formatChanges, healthOf, PRACTICE_FEED, rhythmOf, rhythmText, staleOn, suggestedMapping, unitIn } from '../../src/kernel/feedhealth';
import { dateOrders, readRecords, type Connection } from '../../src/kernel/connectors';
import { productMaster } from '../../src/kernel/product';

const H = 3600_000;
const D = 24 * H;
const MON = Date.UTC(2026, 10, 2, 3, 30); // Monday 2 November 2026, 09:00 in India
const cols = ['PO', 'Client', 'Gross weight kg', 'Due'];
const mapping = { po: 'PO', client: 'Client', weight: 'Gross weight kg', required: 'Due' };
const run = (at: number, x: Partial<FeedRun> = {}): FeedRun => ({ at, by: 'u', got: 40, taken: 40, already: 0, refused: 0, reasons: [], columns: cols, dates: { Due: 'dmy' }, unit: 'kg', ...x });
const src = (runs: FeedRun[], x: Partial<FeedSource> = {}): FeedSource => ({ id: 's1', name: 'Acme orders', kind: 'sheet', holds: 'orders', mapping, matchedAt: MON - D, runs: [...runs].sort((a, b) => b.at - a.at), logged: true, ...x });
const weekdays = (n: number) => Array.from({ length: Math.ceil((n / 5) * 7) + 2 }, (_, i) => MON + i * D).filter((t) => ![0, 6].includes(new Date(t).getUTCDay())).slice(0, n);
const last = (a: number[]) => a[a.length - 1];

// ---- false alarms ----
for (let n = 0; n <= 5; n++) {
  const at = weekdays(n);
  const h = healthOf(src(at.map((t) => run(t))), (last(at) ?? MON) + 60 * D);
  ok(`${n} runs and two months of silence raise nothing`, h.state === 'learning' && !h.issue, h.state);
}
const four = weekdays(20); // four weeks, ending on a Friday
for (const [day, off] of [['Saturday', 1], ['Sunday', 2]] as const) ok(`a weekday feed is not quiet on ${day}`, healthOf(src(four.map((t) => run(t))), last(four) + off * D + 12 * H).state === 'fine');
ok('nor on Monday before and a little after its usual time', [0, 3, 6].every((h) => healthOf(src(four.map((t) => run(t))), last(four) + 3 * D + h * H).state === 'fine'));
let early = 0;
for (let i = 6; i < four.length; i++) for (let t = four[i - 1]; t < four[i]; t += H) if (healthOf(src(four.slice(0, i).map((x) => run(x))), t).issue) early++;
ok('replayed hour by hour over its own four weeks, it never cries wolf', early === 0, String(early));
const wedToTue = [2, 3, 4, 7, 8, 9].map((d) => MON + d * D);
ok('a feed under two weeks old has shown nothing about the weekend, so the weekend does not count', healthOf(src([0, 1, 2, 3, 4].flatMap((d) => [run(MON + d * D), run(MON + d * D + 5 * H)])), MON + 6 * D + 20 * H).state === 'fine' && healthOf(src(wedToTue.map((t) => run(t))), last(wedToTue) + D).state === 'fine');
const jitter = four.map((t, i) => t + ((i * 7) % 10) * H);
ok('a file sent at any hour of the day is not quiet for being late in the day', healthOf(src(jitter.map((t) => run(t))), last(jitter) + 3 * D + 9 * H).state === 'fine');
const weekly = Array.from({ length: 8 }, (_, i) => MON + i * 7 * D);
ok('a weekly file is fine for the whole week and two days late', healthOf(src(weekly.map((t) => run(t))), last(weekly) + 9 * D).state === 'fine');
ok('six runs in one morning are one arrival, not a rhythm', arrivalsOf([0, 5, 10, 15, 20, 25].map((m) => run(MON + m * 60_000))).length === 1 && healthOf(src([0, 5, 10, 15, 20, 25].map((m) => run(MON + m * 60_000))), MON + 30 * D).state === 'learning');
ok('a paused feed raises nothing', healthOf(src(four.map((t) => run(t)), { paused: true }), last(four) + 60 * D).state === 'paused');
const none = healthOf(src([run(MON, { refused: undefined })], { logged: false, kind: 'tracking', holds: 'milestones' }), MON + 60 * D);
ok('a source with no log is "not known", with its last data and no problem', none.state === 'unknown' && none.lastAt === MON && !none.issue);
ok('one failed try is said, not raised', healthOf(src([...four.map((t) => run(t)), run(last(four) + H, { got: 0, taken: 0, error: 'timed out' })]), last(four) + 2 * H).state === 'fine');

// ---- quiet ----
const quiet = healthOf(src(four.map((t) => run(t))), last(four) + 5 * D);
ok('missed on Monday and Tuesday, it is quiet by Wednesday', quiet.state === 'quiet' && /Monday to Friday, from 20 arrivals/.test(rhythmText(quiet.rhythm!)) && /for 5 days/.test(quiet.text), quiet.text);
ok('a weekly file missed is quiet before the next one is due', healthOf(src(weekly.map((t) => run(t))), last(weekly) + 12 * D).state === 'quiet');
ok('runs that bring no records are not data', healthOf(src([...four.map((t) => run(t)), run(last(four) + 4 * D, { got: 0, taken: 0 })]), last(four) + 5 * D).state === 'quiet');
ok('time is counted only on the feed’s own days', countedMs(MON + 4 * D, MON + 7 * D, [1, 2, 3, 4, 5]) === D && countedMs(MON, MON - 1, [1]) === 0);
ok('the usual gap is a day', Math.abs(rhythmOf(four.map((t) => run(t)))!.usualMs - D) < 1 && /every day, Monday to Friday/.test(rhythmText(rhythmOf(four.map((t) => run(t)))!)));

// ---- format ----
const renamed = ['PO', 'Client', 'Gross wt', 'Due'];
const t9 = last(four) + 3 * D;
const ren = src([...four.map((t) => run(t)), run(t9, { columns: renamed, unit: undefined, taken: 0, refused: 40 })]);
const rh = healthOf(ren, t9 + H);
ok('a renamed column is a change of format, before and after, with the new match suggested', rh.state === 'format' && rh.changes[0].before === 'Gross weight kg' && rh.changes[0].after === 'Gross wt' && suggestedMapping(ren, rh.changes)?.weight === 'Gross wt', JSON.stringify(rh.changes));
ok('confirming the match settles it', healthOf({ ...ren, mapping: { ...mapping, weight: 'Gross wt' }, matchedAt: t9 + H }, t9 + 2 * H).state !== 'format');
const again = healthOf(src([...ren.runs, run(t9 + D, { columns: renamed, unit: undefined, taken: 0, refused: 40 })]), t9 + D + H);
ok('the same problem on the next run is the same item', again.issue?.key === rh.issue?.key && feedsToCheck([again]).length === 1);
const lb = src([...four.map((t) => run(t)), run(t9, { columns: ['PO', 'Client', 'Gross weight lb', 'Due'], unit: 'lb' })]);
const lbh = healthOf(lb, t9 + H);
ok('a column renamed to another unit is never offered as a match', !!lbh.changes.find((c) => c.field === 'weight')?.blocked && suggestedMapping(lb, lbh.changes) === null && unitIn('Gross weight (KG)') === 'kg' && unitIn('Backlog') === undefined);
const extra = healthOf(src([...four.map((t) => run(t)), run(t9, { columns: [...cols, 'Buyer'] })]), t9 + H);
ok('a new column nobody reads is mentioned and raises nothing', extra.state === 'fine' && !extra.issue && /“Buyer” is new/.test(extra.text));
const us = src([...four.map((t) => run(t)), run(t9, { dates: { Due: 'mdy' } })]);
ok('dates that turn month first are raised, and stay raised', healthOf(us, t9 + H).changes.some((c) => c.kind === 'dates') && healthOf(src([...us.runs, run(t9 + D, { dates: { Due: 'mdy' } }), run(t9 + 2 * D, { dates: { Due: 'mdy' } })]), t9 + 2 * D + H).state === 'format');
ok('until a person confirms them', healthOf({ ...us, matchedAt: t9 + H }, t9 + 2 * H).state === 'fine');
ok('dates that do not settle the order change nothing', healthOf(src([...four.map((t) => run(t)), run(t9, { dates: {} })]), t9 + H).state === 'fine');
ok('a changed format with little history is said, not raised', (() => { const h = healthOf(src([run(MON), run(MON + D), run(MON + 2 * D, { columns: renamed })]), MON + 2 * D + H); return h.state === 'learning' && !h.issue && /Seen, not raised/.test(h.text); })());
ok('no columns on record gives no changes', formatChanges(src([run(MON, { columns: undefined })]), [run(MON, { columns: undefined })]).length === 0);

// ---- refused and failing ----
const some = four.map((t, i) => run(t, { refused: i % 3 === 0 ? 2 : 0 }));
ok('a jump in refusals is raised', healthOf(src([...some, run(t9, { taken: 22, refused: 18 })]), t9 + H).state === 'refused');
ok('a little more than usual is not', healthOf(src([...some, run(t9, { refused: 4 })]), t9 + H).state === 'fine');
ok('nor is a feed that always refuses many', healthOf(src([...four.map((t, i) => run(t, { refused: 14 + (i % 5) })), run(t9, { refused: 19 })]), t9 + H).state === 'fine');
const bad1 = healthOf(src([...some, run(t9, { refused: 18 })]), t9 + H);
const bad2 = healthOf(src([...some, run(t9, { refused: 18 }), run(t9 + D, { refused: 19 })]), t9 + D + H);
ok('a second bad run is the same item', bad2.state === 'refused' && bad1.issue?.key === bad2.issue?.key, `${bad1.issue?.key} ${bad2.issue?.key}`);
const fail = src([...four.map((t) => run(t)), run(t9, { got: 0, error: 'timed out' }), run(t9 + H, { got: 0, error: 'timed out' })]);
ok('two failed tries in a row are raised', healthOf(fail, t9 + 2 * H).state === 'failing');

// ---- a person's answer, and what rests on it ----
const say = (action: string, issue: string, at: number) => feedAnswers([{ type: 'FEED_ISSUE_SET', actor: 'asha', recordedAt: at, sourceId: 's1', issue, action } as never]);
const now = last(four) + 5 * D;
const aside = healthOf(src(four.map((t) => run(t))), now, { answers: say('later', quiet.issue!.key, now) });
ok('set aside, it leaves My work but the screens still say it', aside.state === 'quiet' && feedsToCheck([aside]).length === 0 && staleOn([aside], 'orders').length === 1);
ok('another problem on the same feed comes back', feedsToCheck([healthOf(ren, t9 + H, { answers: say('later', 'quiet:1', t9) })]).length === 1);
const ended = say('ended', quiet.issue!.key, now);
ok('a feed that stopped for good is not stale, and is judged again when data comes', healthOf(src(four.map((t) => run(t))), now + 90 * D, { answers: ended }).state === 'ended' && healthOf(src([...four.map((t) => run(t)), run(now + D)]), now + D + H, { answers: ended }).state === 'fine');
const ship = (id: string, partyId: string, status: string, done = false) => ({ id, plan: { ref: `R-${id}` }, legs: [{ partyId, status }], actualDelivery: done ? 1 : undefined }) as never;
const carrier = healthOf(src(four.map((t) => run(t)), { holds: 'milestones', partyId: 'P1' }), now, { shipments: [ship('a', 'P1', 'active'), ship('b', 'P2', 'active'), ship('c', 'P1', 'done'), ship('d', 'P1', 'done', true)] });
ok('a carrier’s quiet feed names its shipments in flight only', carrier.affects.shipments.map((s) => s.id).join() === 'a' && carrier.affects.screens.includes('tower'));
ok('what needs a person comes first', feedHealth([src(four.map((t) => run(t)), { id: 'x', name: 'A', logged: false }), src(four.map((t) => run(t)), { name: 'Z' })], now)[0].state === 'quiet');

// ---- the practice feeds, on every day of the week, and the list of sources ----
for (let d = 0; d < 7; d++) {
  const t = MON + 40 * D + d * D + 5 * H;
  const h = feedHealth(feedSources(practiceFeedEvents(t, 'asha')), t + H);
  const st = (id: string) => h.find((x) => x.source.id === id)?.state;
  ok(`practice feeds read as meant (day ${d})`, st(PRACTICE_FEED_IDS.quiet) === 'quiet' && st(PRACTICE_FEED_IDS.renamed) === 'format' && st(PRACTICE_FEED_IDS.usual) === 'fine' && h.every((x) => x.source.simulated), h.map((x) => `${x.source.name}: ${x.state}`).join('; '));
}
// and at every hour: the usual feed used to look overdue from about 21:00 in India until midnight (#879)
const wrong: string[] = [];
for (let hour = 0; hour < 14 * 24; hour++) {
  const t = MON + 40 * D + hour * H + 60_000;
  const h = feedHealth(feedSources(practiceFeedEvents(t, 'asha')), t);
  const st = Object.values(PRACTICE_FEED_IDS).map((id) => h.find((x) => x.source.id === id)?.state).join();
  if (st !== 'quiet,format,fine') wrong.push(`${new Date(t).toISOString().slice(0, 13)}: ${st}`);
}
ok('practice feeds read as meant at every hour of two weeks', wrong.length === 0, `${wrong.length} hours, such as ${wrong.slice(0, 4).join('; ')}`);
ok('practice feeds carry the mark the import list leaves out', Object.values(PRACTICE_FEED_IDS).every((id) => id.startsWith(PRACTICE_FEED)));
const pt = MON + 40 * D;
const pe = practiceFeedEvents(pt, 'asha');
const ph = feedHealth(feedSources(pe), pt).find((x) => x.source.id === PRACTICE_FEED_IDS.renamed)!;
const set = pe.filter((e) => e.type === 'DATA_SOURCE_SET').find((e) => (e as never as { dataSource: { id: string } }).dataSource.id === PRACTICE_FEED_IDS.renamed)! as never as { dataSource: object };
const fixed = { ...set, recordedAt: pt + H, confirmed: true, dataSource: { ...set.dataSource, mapping: suggestedMapping(ph.source, ph.changes) } };
const after = feedHealth(feedSources([...pe, fixed as never]), pt + 2 * H).find((x) => x.source.id === PRACTICE_FEED_IDS.renamed)!;
ok('confirming the practice match settles the item, but the refused file is still said to be missing', after.state === 'waiting' && !after.issue && staleOn([after], 'orders').length === 1 && /Bring that file in again/.test(after.text), after.state);
const good = healthOf({ ...ren, mapping: { ...mapping, weight: 'Gross wt' }, matchedAt: t9 + H, runs: [run(t9 + 2 * H, { columns: renamed }), ...ren.runs] }, t9 + 3 * H);
ok('and a good run after it makes the feed fine again', good.state === 'fine', good.state);
const E = (x: object) => ({ id: 'e', aggregateId: 'a', shipmentId: 'a', occurredAt: MON, recordedAt: MON, source: 'system', actor: 'u', ...x }) as never;
const con = { id: 'c1', connectorId: 'sim-erp', name: 'ERP', entity: 'orders', mapping: { po: 'PO' }, paused: false };
const listed = feedSources([
  E({ type: 'CONNECTION_SET', connection: con }),
  E({ type: 'CONNECTION_SET', connection: { ...con, paused: true }, recordedAt: MON + D }),
  E({ type: 'CONNECTOR_SYNCED', connectionId: 'c1', entity: 'orders', test: false, fetched: 60, taken: 0, already: 0, refused: [{ row: 1, msg: 'x' }], refusedCount: 60, attempts: 1 }),
  E({ type: 'CONNECTOR_SYNCED', connectionId: 'c1', entity: 'orders', test: true, fetched: 60, taken: 0, already: 0, refused: [], attempts: 1 }),
  E({ type: 'MILESTONE', source: 'edi', actor: 'edi:XX' }),
  E({ type: 'MILESTONE', source: 'system', actor: 'carrier:ZZZZ' }),
  E({ type: 'MILESTONE', source: 'sim', actor: 'sim' }),
  E({ type: 'MILESTONE', source: 'manual', actor: 'u' }),
  E({ type: 'SENSOR_READINGS', source: 'sensor', provider: 'sample', deviceId: 'd' }),
]);
const by = (id: string) => listed.find((x) => x.id === id);
ok('a connection is listed with its real runs, test runs left out; pausing it is not a change of match', by('c1')?.runs.length === 1 && by('c1')?.runs[0].refused === 60 && by('c1')?.paused === true && by('c1')?.matchedAt === MON);
ok('EDI, tracking and sensors are listed as not logged; simulated and typed-in milestones are no feed', listed.length === 4 && ['edi:XX', 'tracking:ZZZZ', 'feed-sensor'].every((id) => by(id)?.logged === false && healthOf(by(id)!, MON + D).lastAt === MON) && feedHealth(listed, MON + 90 * D).every((h) => !h.issue));

const imp = E({ type: 'DATA_IMPORTED', importId: 'i', sourceId: 'edi:XX', sourceName: 'XX EDI', holds: 'status updates', columns: [], got: 3, taken: 3, already: 0, refused: 0, reasons: [], recordedAt: MON + H });
const ms = E({ type: 'MILESTONE', source: 'edi', actor: 'edi:XX' });
ok('once a route logs its runs it is judged, whichever came first', [[ms, imp], [imp, ms]].every((l) => { const [f] = feedSources(l); return f.logged && f.kind === 'edi' && f.partyId === 'XX' && f.name === 'XX EDI' && f.runs.length === 1; }));

// ---- the sync log says enough to judge a connection ----
const c: Connection = { id: 'c1', connectorId: 'x', name: 'ERP', entity: 'items', mapping: { sku: 'Material', description: 'Text' }, paused: false };
const recs = Array.from({ length: 60 }, (_, i) => ({ Item: `A${i}`, Text: 'x', Due: `${(i % 28) + 1}/12/2026` }));
const r = readRecords(c, recs, { orders: new Set<string>(), master: productMaster([], false) }, false).run;
ok('a sync logs the columns, how its dates read and every refused record', r.columns?.join() === 'Item,Text,Due' && r.dates?.Due === 'dmy' && r.refusedCount === 60);
ok('dates that fit both orders are left out, and so is a column that is mostly not dates', !('a' in dateOrders([{ a: '03/04/2026' }])) && !('b' in dateOrders([{ b: '2026-01-01' }, { b: 'x' }])) && dateOrders([{ a: '12/31/2026' }]).a === 'mdy');
done();
