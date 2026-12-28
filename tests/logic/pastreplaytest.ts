// A company's own past, replayed (#1405): the made-up six months gives back the answers written into it, and no later fact is
// used on an earlier day. The second is proved by changing every later fact, for each day, and by a reader that leaks on purpose.
import { ok, done } from './_ok';
import { sealPast, type DayReader } from '../../src/kernel/pastvault';
import { aheadOf, fateOf, judge, MAX_ROWS, PAST_FIELDS, pastHeadline, pastLeftOut, pastTable, readPast, replayDays, replayPast, runPast, scorePast, type Judged, type Raised } from '../../src/kernel/pastreplay';
import { samplePast, type Answer } from '../../src/kernel/pastreplaysample';
import { guessMapping } from '../../src/kernel/sheets';
import { MODE_SLA } from '../../src/kernel/sla';
import { active, DEFAULT_CONFIG, setActive } from '../../src/kernel/config';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const map = (rows: string[][]) => guessMapping(pastTable(rows).headers, PAST_FIELDS);
const go = (rows: string[][]) => replayPast(rows, map(rows));

// ---------- the known answers ----------
const S = samplePast();
const R = go(S.rows);
const answer = (j: Judged, w: Judged['app'], notice = 1): Answer => (j.late ? fateOf(j.planned, w, notice) : w.length ? 'false' : 'quiet');
const wrong = (js: Judged[], who: 'app' | 'plain', later = false) =>
  js.flatMap((j) => {
    const a = S.answers.get(j.ref)!;
    const want = later && who === 'app' ? (a.later ?? a.app) : a[who];
    const got = answer(j, j[who]);
    return got === want && j.late === a.late ? [] : [`${a.story}: ${got}, wanted ${want}`];
  });
const list = (x: string[]) => [...new Set(x)].join('; ');
ok('every shipment with an answer is judged, and no other', R.asRead.length === S.answers.size && R.asRead.every((j) => S.answers.has(j.ref)), `${R.asRead.length} of ${S.answers.size}`);
ok('the app gives back the answer of every story', !wrong(R.asRead, 'app').length, list(wrong(R.asRead, 'app')));
ok('so does the plain rule', !wrong(R.asRead, 'plain').length, list(wrong(R.asRead, 'plain')));
ok('and the app with undated updates a day later', !!R.dayLater && !wrong(R.dayLater, 'app', true).length, list(wrong(R.dayLater ?? [], 'app', true)));
ok('what cannot be judged is listed with its reason', R.read.unjudged.length === S.refused.size && R.read.unjudged.every((u) => S.refused.get(u.ref) === u.why), JSON.stringify(R.read.unjudged));

// ---------- the score, against a count made from the answers ----------
const A = [...S.answers.values()];
const count = (f: (a: (typeof A)[number]) => boolean) => A.filter(f).length;
const now = scorePast(R.asRead);
const later = scorePast(R.dayLater!);
const late = count((a) => a.late);
ok('late shipments', now.late === late);
ok('caught and missed add up to the late ones', now.app.caught.k === count((a) => a.app === 'caught') && now.app.caught.k + now.app.missed.k === late && now.app.missed.k === now.app.withdrawn + now.app.tooLate + now.app.never);
ok('withdrawn, too late and never are told apart', now.app.withdrawn === count((a) => a.app === 'withdrawn') && now.app.withdrawn > 0 && now.plain.withdrawn === count((a) => a.plain === 'withdrawn') && now.plain.withdrawn > 0 && now.app.tooLate === count((a) => a.app === 'tooLate') && now.app.never === count((a) => a.app === 'never'));
ok('false alarms are of all warnings given, not only those in time', now.app.falseAlarms.k === count((a) => a.app === 'false') && now.app.falseAlarms.n === count((a) => a.app !== 'quiet' && a.app !== 'never'));
ok('a rate carries its range', now.app.caught.range![0] < now.app.caught.k / late && now.app.caught.range![1] > now.app.caught.k / late);
ok('a day later, the false alarms rise by the runs that were on time', later.app.caught.k === count((a) => (a.later ?? a.app) === 'caught') && later.app.falseAlarms.k === count((a) => (a.later ?? a.app) === 'false') && later.app.falseAlarms.k > now.app.falseAlarms.k, `${now.app.falseAlarms.k} and ${later.app.falseAlarms.k}`);
ok('on this file the app beats the plain rule, on the same shipments', now.against.verdict === 'better' && now.against.lo! > 0 && Math.abs(now.against.gain - (now.app.right.k - now.plain.right.k) / now.judged) < 1e-9);
ok('the spread of notice holds every late shipment warned of before its promise', now.app.notice.bands.reduce((a, b) => a + b, 0) === now.app.notice.n && now.app.notice.n >= now.app.caught.k);
const slow = R.asRead.find((j) => S.answers.get(j.ref)!.story === 'slowShip')!;
ok('days ahead, by hand: told on day 10, seen at 08:00 on day 11, promised for noon on day 26', Math.abs(aheadOf(slow.planned, slow.app, 1)! - 15 - 4 / 24) < 1e-9 && slow.app[0].rule === 'ETA_DRIFT' && slow.app.length === 1, String(aheadOf(slow.planned, slow.app, 1)));
ok('the plain rule by hand: arrival overdue from noon on day 20, seen on day 21', Math.abs(aheadOf(slow.planned, slow.plain, 1)! - 5 - 4 / 24) < 1e-9);
const scare = R.asRead.find((j) => S.answers.get(j.ref)!.story === 'scareThenLate')!;
ok('a warning taken back is not a catch: seen day 11 to day 16, then nothing until day 27, promised for day 26', scare.app.length === 2 && Math.abs((scare.planned - scare.app[0].from) / D - 15 - 4 / 24) < 1e-9 && Math.abs((scare.planned - scare.app[0].to!) / D - 10 - 4 / 24) < 1e-9 && scare.app[1].from > scare.planned && aheadOf(scare.planned, scare.app, 1) === null);
ok('it was one while it stood: at 12 days’ notice it counts', fateOf(scare.planned, scare.app, 12) === 'caught' && fateOf(scare.planned, scare.app, 10.1) === 'withdrawn');
const lost = R.asRead.filter((j) => S.answers.get(j.ref)!.story === 'lost');
ok('never delivered, and the file runs past it: judged late, with no hours', lost.length === 3 && lost.every((j) => j.late && j.delivered === undefined && j.lateH === undefined) && now.undelivered === 3);
// the notice is a choice: a warning with less than it is a miss, and a false alarm stays one
const strict = scorePast(R.asRead, 5);
ok('asking for five days catches fewer and moves them to too late', strict.app.caught.k < now.app.caught.k && strict.app.withdrawn + strict.app.tooLate - now.app.withdrawn - now.app.tooLate === now.app.caught.k - strict.app.caught.k && strict.app.never === now.app.never);
ok('and hides no false alarm', strict.app.falseAlarms.k === now.app.falseAlarms.k && strict.app.falseAlarms.n === now.app.falseAlarms.n);
const hour = scorePast(R.asRead, 0);
ok('a warning after planned delivery is never a catch, whatever the notice', hour.app.caught.k === R.asRead.filter((j) => j.late && j.app.some((w) => w.from <= j.planned && (w.to ?? Infinity) > j.planned)).length && hour.app.tooLate > 0);

// ---------- no later fact is used on an earlier day ----------
/** The same file with every fact known after `T` changed: moved, taken away, or turned round; those known by `T` as they were. One
 *  fact always stays to come, because the days are looked at until the file ends and that is all the loop is told of the rest. */
function scramble(events: readonly KernelEvent[], T: number, how: number): KernelEvent[] {
  const end = Math.max(...events.map((e) => e.recordedAt));
  return events.flatMap((e, i): KernelEvent[] => {
    if (e.recordedAt <= T || e.type !== 'MILESTONE') return [e];
    const k = (i * 7 + how * 3) % 4;
    const known = T + 1 + ((i * 7919 + how * 104729) % (60 * D));
    if (k === 0 && e.recordedAt !== end) return [];
    if (k === 1) return [{ ...e, at: e.at + 9 * D, recordedAt: known, occurredAt: known }];
    if (k === 2) return [{ ...e, at: Math.max(T + 1, e.at - 9 * D), recordedAt: known, occurredAt: known }];
    return [{ ...e, classifier: e.classifier === 'ACT' ? 'EST' : 'ACT', at: known + 5 * D, recordedAt: known, occurredAt: known }];
  });
}
const P = readPast(S.rows, map(S.rows));
type Open = (events: readonly KernelEvent[]) => DayReader<KernelEvent>;
const sealed: Open = (e) => sealPast(e).reader;
const said = (r: Raised[], T: number) => JSON.stringify(r.filter((x) => x.at <= T).sort((a, b) => a.at - b.at || (a.id + a.who < b.id + b.who ? -1 : 1)));
/** The days whose results change when only later facts do. */
function leaks(open: Open): { days: number; changed: number } {
  const whole = replayDays(open(P.events));
  const first = Math.min(...P.events.map((e) => e.recordedAt));
  const last = Math.max(...P.events.map((e) => e.recordedAt));
  let days = 0;
  let changed = 0;
  // the looks are at 08:00 India time
  for (let T = Math.floor((first + 5.5 * 36e5) / D) * D + 2.5 * 36e5; T < last; T += D) {
    days++;
    if (said(whole, T) !== said(replayDays(open(scramble(P.events, T, days))), T)) changed++;
  }
  return { days, changed };
}
const honest = leaks(sealed);
ok('for every day, changing everything known later changes nothing said up to that day', honest.days > 150 && honest.changed === 0, `${honest.changed} of ${honest.days} days changed`);
/** Readers that leak on purpose: the same facts, handed over early. */
const early = (ms: number): Open => (events) => {
  const all = [...events].sort((a, b) => a.recordedAt - b.recordedAt);
  let i = 0;
  return { first: all[0].recordedAt, more: () => i < all.length, next: (t) => { const from = i; while (i < all.length && all[i].recordedAt <= t + ms) i++; return all.slice(from, i); } };
};
const dayEarly = leaks(early(D));
ok('a reader that leaks one day fails the same test', dayEarly.changed > 0, `${dayEarly.changed} of ${dayEarly.days}`);
const hourEarly = leaks(early(3 * 36e5));
ok('so does one that leaks three hours', hourEarly.changed > 0, `${hourEarly.changed} of ${hourEarly.days}`);
ok('and one that hands over everything at once', leaks(early(Infinity)).changed > 0);

// the vault itself
const v = sealPast(P.events);
const refused = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
ok('the outcomes are shut before the last day', refused(() => v.outcomes()));
v.reader.next(v.reader.first!);
ok('and still shut after the first', refused(() => v.outcomes()) && v.reader.more());
ok('the past is not read backwards', refused(() => v.reader.next(v.reader.first! - 1)) && refused(() => v.reader.next(NaN)));
v.reader.next(Infinity > 9e15 ? 9e15 : 0);
ok('they open after the last fact', v.outcomes().length === P.events.length);
ok('a fact cannot be changed from inside or out', refused(() => { 'use strict'; (v.outcomes()[0] as { recordedAt: number }).recordedAt = 1; }) && v.outcomes()[0] !== P.events[0]);
ok('the reader offers nothing else', Object.keys(v.reader).sort().join() === 'first,more,next');
ok('a fact with no time is not taken', refused(() => sealPast([{ recordedAt: NaN }])));

// ---------- settings of today do not reach the past ----------
const before = JSON.stringify(runPast(P));
const keep = structuredClone(active());
const road = { ...MODE_SLA.road };
MODE_SLA.road.etaDriftH = 400;
MODE_SLA.ocean.milestoneGraceH = 900;
setActive({ ...DEFAULT_CONFIG, rules: { version: 9, etaDriftH: { ocean: 9999, air: 9999, road: 9999, warehouse: 9999 } }, aliases: { version: 9, location: {}, status: { delivered: 'ARRIVED' } } });
ok('a team’s own thresholds, and what the app has learned, change nothing', JSON.stringify(runPast(readPast(S.rows, map(S.rows)))) === before);
ok('and are put back as they were', MODE_SLA.road.etaDriftH === 400 && MODE_SLA.ocean.milestoneGraceH === 900 && active().rules.version === 9);
Object.assign(MODE_SLA.road, road);
MODE_SLA.ocean.milestoneGraceH = 12;
setActive(keep);

// ---------- reading the file ----------
const HEAD = S.rows[0];
const one = (...rows: string[][]) => { const f = [HEAD, ...rows]; return readPast(f, map(f)); };
const row = (o: { step?: string; planned?: string; actual?: string; expected?: string; received?: string; ref?: string; mode?: string }) => [o.ref ?? 'A-1', o.step ?? 'Delivered', o.planned ?? '', o.actual ?? '', o.expected ?? '', o.received ?? '', o.mode ?? 'Road', 'Delhi'];
const ms = (e: KernelEvent[]) => e.filter((x) => x.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }>[];
const ist = (s: string) => Date.parse(`${s}+05:30`);
{
  const p = one(row({ planned: '2026-03-04 12:00', expected: '2026-03-06 12:00' }), row({ planned: '2026-03-04 12:00', actual: '2026-03-06 12:00' }));
  ok('an expected date with no received time is refused, listed with its row, and not used', p.refusedExpected.length === 1 && p.refusedExpected[0].row === 2 && ms(p.events).every((e) => e.classifier === 'ACT'));
  ok('an update with no received time counts from its own date, and is counted', p.undated.length === 1 && ms(p.events)[0].recordedAt === ist('2026-03-06T12:00'));
}
{
  const p = one(row({ planned: '2026-03-04', actual: '2026-03-05', received: '2026-03-06' }));
  const plan = p.events.find((e) => e.type === 'SHIPMENT_CREATED')!;
  ok('a day with no time is known at its end, never earlier', ms(p.events)[0].recordedAt === ist('2026-03-06T23:59'));
  ok('days are compared as days', ms(p.events)[0].at - (plan.type === 'SHIPMENT_CREATED' ? plan.plan.legs[0].milestones[0].plannedAt : 0) === D);
  const q = one(row({ planned: '2026-03-04 14:00', actual: '2026-03-04' }));
  ok('a day against a planned hour is not read as late', ms(q.events)[0].at === ist('2026-03-04T14:00'));
}
{
  const p = one(row({ planned: '2026-03-04', actual: 'soon' }), row({ step: 'Teleported', planned: '2026-03-04' }), row({ mode: 'Camel', planned: '2026-03-04' }), row({ ref: '', planned: '2026-03-04' }), row({ planned: '2026-03-04', actual: '2026-03-09', received: '2026-03-05' }), row({ step: 'Arrived', actual: '2026-03-03' }), row({ ref: 'B', planned: '31-02-2026' }));
  const at = (n: number, words: RegExp) => p.errors.some((e) => e.row === n && words.test(e.msg));
  ok('bad rows are listed with their row and reason', at(2, /unreadable actual/) && at(3, /not one the app knows/) && at(4, /not ocean, air or road/) && at(5, /no shipment reference/) && at(6, /received before it happened/) && at(8, /unreadable planned/), JSON.stringify(p.errors));
  const q = one(row({ step: 'Arrived', actual: '2026-03-03' }), row({ planned: '2026-03-04', actual: '2026-03-04' }));
  ok('a step with no planned date anywhere is listed and left out', q.errors.some((e) => e.row === 2 && /no planned date/.test(e.msg)) && ms(q.events).length === 1);
}
{
  const f = [HEAD.filter((h) => h !== 'Planned date'), ...S.rows.slice(1, 4).map((r) => r.filter((_, i) => i !== 2))];
  ok('a file with no planned date is refused by name', /Missing columns: Planned date/.test(readPast(f, map(f)).errors[0]?.msg ?? ''));
  const twice = [['Shipment', 'Step', 'Planned date', 'Actual date', 'Actual date'], ['A', 'Delivered', '2026-03-04', '2026-03-04', '2026-03-05']];
  ok('a repeated heading is refused', /Repeated column heading/.test(readPast(twice, map(twice)).errors[0]?.msg ?? ''));
  const big = [HEAD, ...Array.from({ length: MAX_ROWS + 1 }, () => row({ planned: '2026-03-04' }))];
  ok('a file over the size limit is refused whole', /the most is/.test(readPast(big, map(big)).errors[0]?.msg ?? '') && !readPast(big, map(big)).events.length);
  const titled = [['Tracking report'], [], ...S.rows];
  ok('a title above the headings is passed over', readPast(titled, map(titled)).shipments === P.shipments);
  const noMode = [HEAD.slice(0, 6), row({ planned: '2026-03-04', actual: '2026-03-04' }).slice(0, 6)];
  ok('with no mode column, the person’s choice is used, and without one the row is refused', readPast(noMode, map(noMode), 'air').events.length === 2 && /no mode/.test(readPast(noMode, map(noMode)).errors[0].msg));
}
{
  const dated = one(row({ planned: '2026-03-04', received: '2026-03-01' }), row({ planned: '2026-03-08', actual: '2026-03-08', received: '2026-03-08' }));
  const j = runPast(dated)[0];
  ok('a promise moved later is still judged by the first one', j.late && Math.abs(j.lateH! - 96) < 1e-9, String(j.lateH));
}
{
  // road: four hours' allowance after noon on 4 March. The file's last update is another shipment's
  const file = (end: string) => { const f = [HEAD, row({ planned: '2026-03-04 12:00' }), row({ ref: 'Z', planned: end, actual: end, received: end })]; return replayPast(f, map(f)); };
  const past = file('2026-03-04 16:01'), short = file('2026-03-04 16:00');
  ok('not delivered: late once the file runs past the promise and the allowance, and left out until then', past.asRead.some((j) => j.ref === 'A-1' && j.late) && !past.read.unjudged.length && !short.asRead.some((j) => j.ref === 'A-1') && short.read.unjudged[0]?.why === 'noDelivery');
}
ok('how many were left out, and why, is one sentence', /^\d+ of \d+ shipments were judged\. Left out: 1 \(no planned.*1 \(a planned date changed.*1 \(not delivered, and not yet late/.test(pastLeftOut(R.read)), pastLeftOut(R.read));

// ---------- what the page says first ----------
const lines = pastHeadline(now, later);
ok('misses first, then false alarms, then what was caught, then the same a day later', /^Missed \d+ of \d+ late/.test(lines[0]) && /false alarms/.test(lines[1]) && /^Warned of \d+ of \d+ at least 1 day ahead/.test(lines[2]) && new RegExp(`a day later: ${later.app.missed.k} of ${late} missed, ${later.app.falseAlarms.k} of`).test(lines[3]), lines.join(' | '));
const swap = (js: Judged[]) => js.map((j) => ({ ...j, app: j.plain, plain: j.app }));
ok('when the plain rule does better, that is said before anything else', /plain rule.*did better/.test(pastHeadline(scorePast(swap(R.asRead)), null)[0]));
ok('when neither is clearly better, that is said first too', /did not clearly beat/.test(pastHeadline(scorePast(R.asRead.map((j) => ({ ...j, plain: j.app }))), null)[0]));
ok('too few to compare is said', /too few to say/.test(pastHeadline(scorePast(R.asRead.slice(0, 5)), null)[0]));
ok('nothing to judge is said, not a zero', pastHeadline(scorePast([]), null)[0] === 'No shipment in this file could be judged.');
ok('no shipment is judged from the warnings alone', judge([], [], 0).length === 0);
done();
