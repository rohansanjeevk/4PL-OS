// The prediction scorecard (#1404): known outcomes give the known answer, an unknown outcome is never right or wrong,
// practice and live never mix, and no claim uses a fact recorded after it was said.
import { ok, done } from './_ok';
import { readFileSync } from 'node:fs';
import { MOVED_ON, NOT_SCORED, oneLog, ROWS, scoreClaims, scorecard, type RowId, type Scored } from '../../src/kernel/predscore';
import { heldUp, MIN_N, wilson } from '../../src/kernel/metrics';
import { SETTLE_H } from '../../src/kernel/evoshadow';
import { withConfig, DEFAULT_CONFIG } from '../../src/kernel/config';
import { agents, arrivals, books, D, H, learned, later, money, ops, PLAN, ship, t0 } from './_predlog';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const FULL = { from: 0, to: Infinity };
const row = (xs: readonly Scored[], id: RowId, f = FULL) => scorecard(xs, f).find((r) => r.row.id === id)!;
const fate = (xs: readonly Scored[], id: string) => xs.find((x) => x.id === id)?.fate;

// ---------- arrival times: ten shipments, the answer known beforehand ----------
const a = scoreClaims(arrivals, 'sandbox', later);
const r72 = row(a, 'arrival72');
ok('arrival: six of nine known outcomes were within 12 hours', r72.score.k === 6 && r72.score.n === 9 && !r72.score.few, JSON.stringify(r72.score));
ok('its range is the Wilson range of 6 in 9', r72.score.lo === wilson(6, 9)[0] && r72.score.hi === wilson(6, 9)[1]);
ok('the shipment with no delivery is unknown, not right and not wrong', r72.unknown === 1 && fate(a, 'arrival72|a9')!.state === 'unknown');
ok('how far off: the middle miss of six at 0 h and three at 20 h is 0 h', r72.miss!.value === 0 && r72.miss!.n === 9);
ok('a later delivery than said is a negative error', fate(a, 'arrival72|a6')!.errH === -20 && fate(a, 'arrival72|a6')!.why.includes('20 hours later'));
ok('the moment is counted back from the planned delivery, not the actual one', a.find((x) => x.id === 'arrival72|a5')!.saidAt === t0 + 5 * H + PLAN - 72 * H);
ok('nothing is scored until a week after the planned delivery, even once delivered', (() => {
  const s = scoreClaims(arrivals, 'sandbox', t0 + PLAN + SETTLE_H * H - H);
  return s.filter((x) => x.row === 'arrival72').length === 10 && s.every((x) => x.fate.state === 'open');
})());
ok('under eight known outcomes there is a count and no rate', (() => {
  const s = row(scoreClaims(arrivals.slice(0, 7 * 3), 'sandbox', later), 'arrival72').score;
  return MIN_N === 8 && s.few && s.n === 7 && s.k === 6 && s.value === null && s.lo === null;
})());
ok('no known outcome at all gives no rate, not 100%', heldUp(0, 0).value === null && row(scoreClaims(ship('z', t0, 0, null), 'sandbox', later), 'arrival72').score.n === 0);
ok('by week: the ten were said in one week, which carries its own count', r72.weeks.length === 1 && r72.weeks[0].right === 6 && r72.weeks[0].wrong === 3 && r72.weeks[0].notKnown === 1 && r72.weeks[0].start === t0 + 7 * D);
ok('the period is the time it was said', row(a, 'arrival72', { from: later, to: Infinity }).score.n === 0);
ok('a client’s filter leaves the others out', scorecard(a, { ...FULL, client: 'NOBODY' }).every((r) => !r.claims.length));
ok('settings learned later do not reach the replay', JSON.stringify(withConfig({ ...DEFAULT_CONFIG, eta: { version: 9, laneDelayH: { Manual: 100 } } }, () => scoreClaims(arrivals, 'sandbox', later))) === JSON.stringify(a));

// ---------- a learned model in use: what it said was not kept ----------
const lm = scoreClaims([...arrivals, ...learned], 'sandbox', later);
ok('while a learned model was in use the prediction is apart, before it is scored as usual', row(lm, 'arrival24').apart === 10 && row(lm, 'arrival24').score.n === 0 && row(lm, 'arrival72').score.n === 9);

// ---------- late risk, moves and refusals ----------
const o = scoreClaims(ops, 'sandbox', later);
const mv = row(o, 'move');
ok('moves: one of two carried out was on time, too few for a rate', mv.score.k === 1 && mv.score.n === 2 && mv.score.few);
ok('a refused move is never in the count: it shows how things went without it', mv.refused.n === 3 && mv.refused.well === 1 && mv.refused.badly === 1 && mv.refused.unknown === 1);
ok('approved but not carried out, and never decided, are apart', mv.apart === 2 && fate(o, 'move|P2|y1')!.state === 'apart');
const rd = row(o, 'radar');
ok('radar: late is right, on time is wrong, each shipment once', rd.score.k === 1 && rd.score.n === 2 && rd.claims.length === 4);
ok('a warning followed by a move is unknown, as is one with no delivery', fate(o, 'radar|m1')!.state === 'unknown' && fate(o, 'radar|m5')!.state === 'unknown' && rd.unknown === 2);
const pl = row(o, 'planLate');
// done with the move: m1 at 0.3 and on time (right), m2 at 0.3 and late (wrong); without: m3 0.8 on time (wrong), m4, m6 0.8 late (right), w1 0.7 late (right)
ok('chances: the one for what was done is judged', pl.score.k === 4 && pl.score.n === 6, JSON.stringify(pl.score));
ok('late expected is the sum of the chances, beside late seen', Math.abs(pl.expected!.late - 3.7) < 1e-9 && pl.expected!.seen === 4 && pl.expected!.n === 6, JSON.stringify(pl.expected));

// ---------- the exceptions desk ----------
const de = row(scoreClaims(agents, 'sandbox', later), 'desk');
ok('desk: its recorded outcomes, one good and one bad; one with nothing heard is unknown', de.score.k === 1 && de.score.n === 2 && de.unknown === 1);
ok('desk: a right one that rests only on nothing contradicting it is counted as such, and the line says so', (() => {
  const quiet = agents.map((e) => (e.type === 'AGENT_OUTCOME' ? ({ ...e, items: e.items.map((x) => ({ ...x, why: MOVED_ON })) } as KernelEvent) : e));
  const q = row(scoreClaims(quiet, 'sandbox', later), 'desk');
  return de.weak === 0 && q.weak === 1 && q.score.k === 1 && q.row.right.includes('weaker evidence');
})());
ok('the desk still words that outcome this way', readFileSync('src/kernel/agents/lead.ts', 'utf8').includes(MOVED_ON));
ok('desk: before 30 days the same one is open', row(scoreClaims(agents, 'sandbox', t0 + 10 * D), 'desk').open === 1);
ok('desk: a refused one stays apart from the rate, and a shadow answer is not shown at all', de.refused.n === 1 && de.refused.unknown === 1 && !de.claims.some((c) => c.ref === 'S'));

// ---------- invoice findings ----------
const m = scoreClaims(money, 'sandbox', later);
const di = row(m, 'dispute');
ok('disputes: one of two settled ones brought money back', di.score.k === 1 && di.score.n === 2 && di.open === 1 && di.unknown === 1);
ok('half of what was asked came back', fate(m, 'dispute|i1')!.back === 0.5);
ok('a flag a person accepted is refused, and nobody knows whether it was right', di.refused.n === 1 && di.refused.unknown === 1);
const fi = row(m, 'finding');
ok('findings: realised is right, rejected is wrong, open is open', fi.score.k === 1 && fi.score.n === 2 && fi.open === 1 && fate(m, 'finding|c1')!.back === 0.8);

// ---------- bookings, and whether the stated range held ----------
const b = scoreClaims(books, 'sandbox', later);
const rg = row(b, 'bookingRange');
ok('the range held 7 times in 10, beside the 80% it claims', rg.score.k === 7 && rg.score.n === 10 && rg.score.value === 0.7 && rg.row.claims === 0.8, JSON.stringify(rg.score));
const bk = row(b, 'booking');
ok('nine of ten bookings arrived by the date needed', bk.score.k === 9 && bk.score.n === 10);
ok('the refused booking is shown as late, booked another way, and is not in the rate', bk.refused.n === 1 && bk.refused.badly === 1);

// ---------- no later fact is used ----------
const all = [...arrivals, ...ops, ...agents, ...money, ...books, ...learned].sort((x, y) => x.recordedAt - y.recordedAt);
const said = ({ fate: _f, ...c }: Scored) => JSON.stringify(c);
const full = scoreClaims(all, 'sandbox', later);
const cuts = [...Array(120)].map((_, i) => t0 + i * 5 * H + 1234);
const bad: string[] = [];
let compared = 0;
for (const cut of cuts) {
  const then = scoreClaims(all.filter((e) => e.recordedAt <= cut), 'sandbox', cut);
  const now = full.filter((x) => x.saidAt <= cut);
  if (then.map((x) => x.id).sort().join() !== now.map((x) => x.id).sort().join()) bad.push(`${cut}: other claims`);
  for (const x of now) {
    compared++;
    const y = then.find((z) => z.id === x.id);
    if (y && said(y) !== said(x)) bad.push(`${x.id}: ${said(y)} then, ${said(x)} now`);
  }
}
ok('cut the log at 120 moments: what was said by then reads the same as it does with everything since', !bad.length && compared > 1000, `${compared} compared; ${bad.slice(0, 2).join(' | ')}`);
ok('the same holds when every later event is made to say something else', (() => {
  const cut = t0 + PLAN - 24 * H; // the last arrival predictions of the first shipments
  const forged = all.map((e) => (e.recordedAt > cut && e.type === 'MILESTONE' ? ({ ...e, at: (e as { at: number }).at + 500 * H } as KernelEvent) : e));
  const a1 = full.filter((x) => x.saidAt <= cut).map(said), a2 = scoreClaims(forged, 'sandbox', later).filter((x) => x.saidAt <= cut).map(said);
  return a1.length > 30 && a1.join() === a2.join();
})());
ok('an event that happened earlier but was recorded later is not used', (() => {
  const lateNews = arrivals.map((e) => (e.shipmentId === 'a5' && e.type === 'MILESTONE' && (e as { code: string }).code === 'DEPARTED' ? { ...e, recordedAt: t0 + PLAN - 30 * H } : e));
  const s = scoreClaims(lateNews, 'sandbox', later);
  const at = (id: string) => s.find((x) => x.id === id)!.at!;
  // 3 days before, the departure was overdue but not reported; 1 day before, its 20 hours were known
  return at('arrival24|a5') === t0 + 5 * H + PLAN + 20 * H && at('arrival72|a5') !== at('arrival24|a5');
})());
ok('events recorded after `now` are ignored', scoreClaims(all, 'sandbox', t0 + D).every((x) => x.saidAt <= t0 + D && x.fate.state !== 'right' && x.fate.state !== 'wrong'));

// ---------- workspaces, and reading from the log alone ----------
const live = ship('a0', t0, 0, 0).map((e) => ({ ...e, ws: 'live' }) as KernelEvent);
ok('live and practice are never counted together, even for one shipment id', (() => {
  const mixed = [...arrivals, ...live];
  const l = scoreClaims(mixed, 'live', later), s = scoreClaims(mixed, 'sandbox', later);
  return l.length === 2 && l.every((x) => x.sid === 'a0') && JSON.stringify(s) === JSON.stringify(a);
})());
ok('an archived shipment’s events are put back, once each', (() => {
  const archived = [{ events: arrivals.filter((e) => e.shipmentId === 'a0' || e.shipmentId === 'a1') } as ShipmentState];
  const log = oneLog([...arrivals.filter((e) => e.shipmentId !== 'a0'), ...live], archived, 'sandbox');
  return log.length === arrivals.length && JSON.stringify(scoreClaims(log, 'sandbox', later)) === JSON.stringify(a);
})());
ok('everything known has an outcome that is known: right and wrong always carry what happened', full.filter((x) => x.fate.state === 'right' || x.fate.state === 'wrong').every((x) => x.fate.why.length > 5) && full.some((x) => x.fate.state === 'unknown'));
// the log is gathered in one pass (#1472): a log out of recorded order is sorted and gathered
// again, and live or not-yet-recorded events interleaved in it are cut, either way scoring
// exactly as the ordered log does — every kind of claim above is in `all`
ok('a reversed or shuffled log scores exactly as the ordered log', (() => {
  const shuffled = all.map((e, i) => [(i * 37) % all.length, e] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  return JSON.stringify(scoreClaims([...all].reverse(), 'sandbox', later)) === JSON.stringify(full) && JSON.stringify(scoreClaims(shuffled, 'sandbox', later)) === JSON.stringify(full);
})());
ok('live and future events interleaved in the log are cut, scoring unchanged', (() => {
  const future = { ...arrivals[0], id: 'future', recordedAt: later + D } as KernelEvent;
  const mixed = [future, ...live, ...all.slice(0, 40), future, ...all.slice(40), ...live];
  return JSON.stringify(scoreClaims(mixed, 'sandbox', later)) === JSON.stringify(full);
})());
ok('each row says what counts as right, and the gaps are listed with a reason', ROWS.every((r) => r.right.length > 20) && NOT_SCORED.length > 0 && NOT_SCORED.every((x) => x.why.length > 20));
done();
