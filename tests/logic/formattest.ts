// Time formatting on screens (src/ui/format.ts): relative times, durations, local times at a place and
// signed hours of drift. Pure functions, so every expected string is exact.
import { ok, done } from './_ok';
import { rel, dur, abs, absAt, day, signedH, took } from '../../src/ui/format';

const M = 60_000;
const H = 60 * M;
const D = 24 * H;
const now = Date.UTC(2026, 11, 17, 6, 0); // 17 Dec 2026 06:00 UTC

// rel: relative to now
ok('rel: under a minute either way is "now"', rel(now + 59_000, now) === 'now' && rel(now - 59_000, now) === 'now');
ok('rel: minutes ahead read "in Nm"', rel(now + 5 * M, now) === 'in 5m', rel(now + 5 * M, now));
ok('rel: minutes behind read "Nm ago"', rel(now - 45 * M, now) === '45m ago', rel(now - 45 * M, now));
ok('rel: from an hour, hours', rel(now + 3 * H, now) === 'in 3h' && rel(now - 3 * H, now) === '3h ago');
ok('rel: hours up to 48', rel(now - 47 * H, now) === '47h ago', rel(now - 47 * H, now));
ok('rel: from 48 hours, days', rel(now + 2 * D, now) === 'in 2d' && rel(now - 10 * D, now) === '10d ago');
ok('rel: rounds to the nearest unit', rel(now + 90 * M, now) === 'in 2h' && rel(now + 89 * M, now) === 'in 1h');

// dur: a span, with a proper minus sign when negative
ok('dur: under an hour in minutes', dur(25 * M) === '25m' && dur(0) === '0m');
ok('dur: hours and minutes', dur(2 * H + 15 * M) === '2h 15m', dur(2 * H + 15 * M));
ok('dur: whole hours drop the minutes', dur(5 * H) === '5h', dur(5 * H));
ok('dur: from 48 hours, days with one decimal', dur(3 * D) === '3.0d' && dur(60 * H) === '2.5d');
ok('dur: negative spans use the minus sign, not a hyphen', dur(-30 * M) === '−30m' && dur(-(2 * H)) === '−2h' && dur(-3 * D) === '−3.0d');

// signedH: drift in hours
ok('signedH: under an hour either way is on time', signedH(0) === 'on time' && signedH(0.9) === 'on time' && signedH(-0.9) === 'on time');
ok('signedH: late shows a plus', signedH(5) === '+5h' && signedH(12.4) === '+12h');
ok('signedH: early shows the minus sign', signedH(-6) === '−6h', signedH(-6));
ok('signedH: from 48 hours, days', signedH(72) === '+3.0d' && signedH(-50) === '−2.1d', `${signedH(72)} ${signedH(-50)}`);

// the last half minute before an hour, or before 48 of them, rounds up to it (#1438): never "31h 60m", "60m" or "48h"
const S = 1000;
ok('dur: just under an hour is an hour', dur(H - 20 * S) === '1h' && dur(-(H - 20 * S)) === '−1h' && dur(H - 40 * S) === '59m', dur(H - 20 * S));
ok('dur: just under 32 hours is 32 hours', dur(32 * H - 20 * S) === '32h' && dur(32 * H - 40 * S) === '31h 59m', dur(32 * H - 20 * S));
ok('dur: just under 48 hours is two days', dur(48 * H - 20 * S) === '2.0d', dur(48 * H - 20 * S));
ok('dur: a few seconds past is no minus nought', dur(-20 * S) === '0m', dur(-20 * S));
ok('rel: just under an hour is an hour, and just under 48 hours two days', rel(now - H + 20 * S, now) === '1h ago' && rel(now + H - 20 * S, now) === 'in 1h' && rel(now - 48 * H + 20 * S, now) === '2d ago', `${rel(now - H + 20 * S, now)} ${rel(now - 48 * H + 20 * S, now)}`);
ok('signedH: just under 48 hours is two days', signedH(47.8) === '+2.0d' && signedH(47.4) === '+47h', signedH(47.8));
const odd: string[] = [];
for (let ms = 0; ms <= 50 * H; ms += 10 * S)
  for (const v of [dur(ms), dur(-ms), rel(now + ms, now), rel(now - ms, now)]) if (/\b60m|\b48h/.test(v)) odd.push(`${ms / S} s: ${v}`);
ok('no span up to 50 hours reads 60m or 48h', !odd.length, odd.slice(0, 5).join(', '));

// absAt: local time at a known place, with its name
const t = Date.UTC(2026, 11, 17, 6, 0);
const mumbai = absAt(t, 'INNSA');
ok('absAt: shows the local time at the place and says so', mumbai.includes('11:30') && mumbai.endsWith('Nhava Sheva (JNPT) local'), mumbai);
const rotterdam = absAt(t, 'NLRTM');
ok('absAt: another time zone gives another clock', rotterdam.includes('07:00') && rotterdam.endsWith('Rotterdam local'), rotterdam);
ok('absAt: an unknown place falls back to the plain time', absAt(t, 'NOWHERE') === abs(t) && absAt(t) === abs(t));
ok('day: day and short month', /^17 Dec$/.test(day(Date.UTC(2026, 11, 17, 12))), day(Date.UTC(2026, 11, 17, 12)));

// took: a solving time, never with the clock's decimals (#1575)
for (const [ms, says] of [[0, 'under 1 ms'], [0.3000000002793968, 'under 1 ms'], [1, '1 ms'], [12.700000000186265, '13 ms'], [1234.5678, '1,235 ms']] as const) ok(`took ${ms}`, took(ms) === says, took(ms));

done();
