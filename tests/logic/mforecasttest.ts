// Forecasts for every measure (#204): weekly values from the catalogue, the level, ranges from past errors
// widening with the horizon, coverage near 80% on a steady series, no forecast with too few weeks, shares kept
// between 0 and 1, and slices.
import { ok, done } from './_ok';
import { series, forecast, leanText, bySlice, weekOf, AHEAD_W, HISTORY_W, MIN_WEEKS } from '../../src/kernel/mforecast';
import { standing } from '../../src/kernel/mtargets';
import { MEASURE } from '../../src/kernel/metrics';

const D = 864e5;
const W = 7 * D;
const now = Date.UTC(2026, 11, 17, 12); // a Thursday
let seed = 3;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let id = 0;
/** `perWeek` shipments a week for `weeks` complete weeks, each on time with probability p. */
const book = (weeks: number, perWeek: number, p: number | ((w: number) => number), carrier = 'A', start = weekOf(now)) => {
  const out: any[] = [];
  for (let w = 1; w <= weeks; w++)
    for (let i = 0; i < perWeek; i++) {
      const pr = typeof p === 'function' ? p(w) : p;
      const on = r() < pr;
      out.push({ id: `x${id++}`, s: { plan: { clientId: 'KES', origin: 'A', destination: 'B' } }, onTime: on, delayH: on ? -2 : 30, costInr: 100, kg: 10, co2Kg: 1, tkm: 10, exceptions: on ? 0 : 1, mode: 'road', carrier, deliveredAt: start - w * W + 2 * D + Math.floor(r() * 3 * D) });
    }
  return out;
};
ok('a week starts on Monday at midnight UTC', new Date(weekOf(now)).getUTCDay() === 1 && weekOf(now) <= now && now - weekOf(now) < W);
const rows = book(HISTORY_W, 40, 0.8);
const s = series(rows, 'onTime', now);
ok('the series covers the last 26 complete weeks, oldest first, leaving out this week', s.length === HISTORY_W && s[s.length - 1].week === weekOf(now) - W && s.every((p, i) => i === 0 || p.week - s[i - 1].week === W));
ok('each week’s value is the catalogue’s own', s[5].value === MEASURE.onTime.calc(rows.filter((x) => weekOf(x.deliveredAt) === s[5].week)).value && s[5].n === 40);
const f = forecast(rows, 'onTime', now)!;
ok('8 weeks ahead, starting this week', f.ahead.length === AHEAD_W && f.ahead[0].week === weekOf(now));
ok('the level is near the true rate', Math.abs(f.ahead[0].mid - 0.8) < 0.05, String(f.ahead[0].mid));
ok('the range holds the level and widens or stays with the horizon', f.ahead.every((a) => a.lo <= a.mid && a.mid <= a.hi) && f.ahead[7].hi - f.ahead[7].lo >= (f.ahead[0].hi - f.ahead[0].lo) * 0.8);
ok('on a steady series about 80% of past actuals fell inside their range', f.coverage != null && f.coverage.share >= 0.6 && f.coverage.share <= 0.95, JSON.stringify(f.coverage));
ok('a share is kept between 0 and 1', forecast(book(HISTORY_W, 20, 0.99), 'onTime', now)!.ahead.every((a) => a.hi <= 1 && a.lo >= 0));
const few = forecast(book(MIN_WEEKS - 1, 40, 0.8), 'onTime', now)!;
ok('under 8 weeks with a value there is no forecast, and it says how many there were', few.ahead.length === 0 && few.weeksWithValue === MIN_WEEKS - 1);
const thin = series(book(HISTORY_W, 5, 0.8), 'onTime', now);
ok('a week with under 8 shipments has no value, except for the shipment count', thin.every((p) => p.value == null) && series(book(HISTORY_W, 5, 0.8), 'shipments', now).every((p) => p.value === 5));
// a shift: the level follows the recent weeks, not the whole history
const shifted = forecast(book(HISTORY_W, 40, (w) => (w <= 6 ? 0.5 : 0.9)), 'onTime', now)!;
ok('the level follows the last 6 weeks', Math.abs(shifted.ahead[0].mid - 0.5) < 0.08, String(shifted.ahead[0].mid));
// delay can be negative; counts cannot
ok('delay may forecast below zero; shipments never do', forecast(book(HISTORY_W, 40, 0.97), 'delay', now)!.ahead[0].mid < 0 && forecast(book(HISTORY_W, 40, 0.8), 'shipments', now)!.ahead.every((a) => a.lo >= 0));
// a measure that has improved for weeks: every past error is on one side, and the range must still hold the forecast (#1424)
const rising = forecast(book(12, 40, (w) => 0.95 - 0.07 * (w - 1)), 'onTime', now)!;
ok('the range holds the forecast when a measure has kept rising', rising.ahead.length === AHEAD_W && rising.ahead.every((a) => a.lo <= a.mid && a.mid <= a.hi), JSON.stringify(rising.ahead[0]));
const short = standing(book(12, 40, (w) => 0.95 - 0.07 * (w - 1)), { measure: 'onTime', dim: 'all', key: '', value: rising.ahead[0].mid + 0.03 }, now);
ok('a target above the forecast is never called likely', short.ahead!.mid < short.value && short.standing !== 'likely', JSON.stringify(short.ahead));
const falling = forecast(book(12, 40, (w) => 0.2 + 0.07 * (w - 1)), 'onTime', now)!;
ok('and when it has kept falling', falling.ahead.every((a) => a.lo <= a.mid && a.mid <= a.hi), JSON.stringify(falling.ahead[0]));
ok('past forecasts all too low: the forecast says to expect more', rising.lean?.way === 'more' && leanText(rising) === 'Past forecasts of this measure were all too low, so expect more than this.', JSON.stringify(rising.lean));
ok('past forecasts all too high: it says to expect less', falling.lean?.way === 'less' && leanText(falling) === 'Past forecasts of this measure were all too high, so expect less than this.', JSON.stringify(falling.lean));
ok('a steady measure says neither', f.lean === undefined && leanText(f) === '');
ok('one miss the other way is “nearly all”, and a lean that starts later says when', leanText({ lean: { way: 'more', all: false, fromWeek: 3 } }) === 'Past forecasts of this measure were nearly all too low, so expect more than this from week 3.');
// slices
const two = [...book(HISTORY_W, 40, 0.9, 'A'), ...book(HISTORY_W, 20, 0.6, 'B'), ...book(3, 40, 0.6, 'C')];
const sl = bySlice(two, 'onTime', 'carrier', now);
ok('each carrier with enough weeks gets its own forecast, busiest first', sl.map((x) => x.key).join() === 'A,B' && sl[0].fc.ahead[0].mid > sl[1].fc.ahead[0].mid);
done();
