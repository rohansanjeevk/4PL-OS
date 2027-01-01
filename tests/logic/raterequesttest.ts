// Weekly rate requests to transporters by link (#406): the request's checks, who may set it up, the week, the
// transporter's view, the answer checks, the projection, and the answers as market figures beside contracts (#398).
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { allows } from '../../src/kernel/roles';
import { sources } from '../../src/kernel/sources';

const marketProviders = await sources.market.load(); // on demand, so the first screen does not carry it (#2123)
import { marketFigures, marketSeries, DEFAULT_MARKET } from '../../src/kernel/market';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import {
  answerErrors,
  practiceAnswers,
  projectRateRequests,
  quoteFigures,
  rateLinkState,
  rateLinkUrl,
  rateRequestMarket,
  requestErrors,
  requestEvent,
  transporterView,
  weekOf,
  weekSummary,
  RATE_REQUEST_SOURCE,
  type RateRequest,
} from '../../src/kernel/raterequest';

const D = 864e5;
const T0 = Date.UTC(2026, 11, 16, 10); // a Wednesday
let n = 0;
const ev = (type: string, at: number, body: Record<string, unknown>, actor = 'u1'): KernelEvent => ({ id: `e${++n}`, aggregateId: '_ratequote:x', shipmentId: '_ratequote', occurredAt: at, recordedAt: at, source: 'manual', actor, type, ...body }) as unknown as KernelEvent;

const req: RateRequest = { id: 'rr_north01', name: 'North India weekly', lanes: [{ from: 'DEL', to: 'BOM' }, { from: 'DEL', to: 'BLR' }], trucks: ['32 ft MXL closed', '20 ft open'], carriers: ['DLV', 'TCI', 'VRL'], weekday: 1, openDays: 3, validDays: 14, active: true };

// ---- the request ----
ok('a sound request has no errors', requestErrors(req).length === 0, requestErrors(req).join(' '));
ok('a request needs lanes, trucks and transporters', requestErrors({ ...req, lanes: [], trucks: [], carriers: [] }).length >= 3);
ok('a lane listed twice, or starting where it ends, is refused', requestErrors({ ...req, lanes: [req.lanes[0], req.lanes[0]] }).some((e) => /twice/.test(e)) && requestErrors({ ...req, lanes: [{ from: 'DEL', to: 'DEL' }] }).some((e) => /different/.test(e)));
ok('more than 10 transporters, or open more than 7 days, is refused', requestErrors({ ...req, carriers: Array.from({ length: 11 }, (_, i) => `C${i}x`) }).length > 0 && requestErrors({ ...req, openDays: 8 }).length > 0);
let refused = '';
try {
  requestEvent(req, false);
} catch (x) {
  refused = (x as Error).message;
}
ok('only an admin sets up a request, in the page and the database list', /admin/.test(refused) && requestEvent(req, true).type === 'RATE_REQUEST_SET' && !allows('contributor', 'RATE_REQUEST_SET') && allows('admin', 'RATE_REQUEST_SET'));

// ---- the week ----
ok('the week is the send day on or before today', weekOf(T0, 1) === '2026-12-14' && weekOf(T0, 3) === '2026-12-16' && weekOf(T0, 4) === '2026-12-10');

// ---- what the transporter sees ----
const v = transporterView(req, 'TCI');
const flat = JSON.stringify(v);
ok('the transporter sees the lanes, trucks and terms, by name', v.lanes.length === 2 && v.trucks.length === 2 && v.carrier !== 'TCI' && v.validDays === 14);
ok('and nothing about other transporters, contracts or margin', !/DLV|VRL|margin|contract|cost/i.test(flat), flat);
let notOn = false;
try {
  transporterView(req, 'MAEU');
} catch {
  notOn = true;
}
ok('a transporter not on the request gets no view', notOn);
ok('a link points at the rates page with the token after the #', rateLinkUrl('https://4pl-os.pages.dev/', 'abc') === 'https://4pl-os.pages.dev/rates.html#t=abc');
ok('a link past its deadline is closed, an answered one stays answered', rateLinkState({ requestId: req.id, week: '2026-12-14', partyId: 'TCI', createdAt: T0, expiresAt: T0 + 3 * D }, T0 + 4 * D) === 'expired' && rateLinkState({ requestId: req.id, week: '2026-12-14', partyId: 'TCI', createdAt: T0, expiresAt: T0 + 3 * D, answeredAt: T0 + D }, T0 + 4 * D) === 'answered');

// ---- the answer's checks (the same as rate_request_link_answer) ----
ok('a sound answer passes', answerErrors(v, [{ lane: 0, truck: '32 ft MXL closed', rateInr: 42000 }]).length === 0);
ok('no rates, an unknown lane or truck, or a silly price is refused', answerErrors(v, []).length > 0 && answerErrors(v, [{ lane: 5, truck: '32 ft MXL closed', rateInr: 42000 }]).length > 0 && answerErrors(v, [{ lane: 0, truck: '40 ft', rateInr: 42000 }]).length > 0 && answerErrors(v, [{ lane: 0, truck: '20 ft open', rateInr: 10 }]).length > 0);
ok('two rates for one lane and truck are refused', answerErrors(v, [{ lane: 0, truck: '20 ft open', rateInr: 30000 }, { lane: 0, truck: '20 ft open', rateInr: 31000 }]).some((e) => /two rates/.test(e)));

// ---- projection, week summary and market figures ----
const set = ev('RATE_REQUEST_SET', T0 - 10 * D, { request: req }, 'admin1');
const ans = (party: string, at: number, rates: { from: string; to: string; truck: string; rateInr: number }[]) => ({ ...ev('RATE_QUOTE_RECEIVED', at, { requestId: req.id, week: '2026-12-14', partyId: party, rates, validTo: at + 14 * D, via: 'link' }, `carrier:${party}`), source: 'link', ws: 'live' }) as KernelEvent;
const a1 = ans('TCI', T0, [{ from: 'DEL', to: 'BOM', truck: '32 ft MXL closed', rateInr: 42000 }, { from: 'DEL', to: 'BLR', truck: '20 ft open', rateInr: 51000 }]);
const a2 = ans('DLV', T0 + 3600e3, [{ from: 'DEL', to: 'BOM', truck: '32 ft MXL closed', rateInr: 45500 }]);
const bad = ans('VRL', T0, [{ from: 'DEL', to: 'BOM', truck: '32 ft MXL closed', rateInr: 3 }]);
const st = projectRateRequests([set, a1, a2, bad]);
ok('the request and the sound answers are projected; an answer with no sound line is dropped', st.requests.size === 1 && st.quotes.length === 2);
const wk = weekSummary(st, req.id, '2026-12-14')!;
ok('who answered and who did not, per week', wk.answered.join() === 'DLV,TCI' && wk.notAnswered.join() === 'VRL');
const figs = quoteFigures(st);
ok('each answered line is a dated figure per trip, labelled as a carrier rate request per transporter', figs.length === 3 && figs.every((f) => f.unit === 'trip' && f.mode === 'road' && f.ccy === 'INR' && f.source.startsWith(`${RATE_REQUEST_SOURCE}: `) && f.via === 'link'));
ok('the rate request source is read through the market seam', marketProviders.includes(rateRequestMarket) && marketFigures(marketProviders, { events: [set, a1, a2], now: T0 + D }).filter((f) => f.provider === 'rate-request').length === 3);
const series = marketSeries(marketFigures([rateRequestMarket], { events: [set, a1, a2], now: T0 + D }), T0 + D, DEFAULT_MARKET);
ok('each transporter is its own series', new Set(series.map((s) => s.source)).size === 2);
ok('rate request answers never reach the client portal', !PORTAL_EVENT_TYPES.some((t) => t.startsWith('RATE_')));

// ---- practice answers ----
let liveRefused = false;
try {
  practiceAnswers(req, '2026-12-14', false, T0);
} catch {
  liveRefused = true;
}
const p = practiceAnswers(req, '2026-12-14', true, T0);
ok('practice answers are for the sandbox only, marked as samples, and deterministic', liveRefused && p.length > 0 && p.every((x) => x.event.via === 'sample') && JSON.stringify(p) === JSON.stringify(practiceAnswers(req, '2026-12-14', true, T0)));
ok('practice prices stay within the limits a link accepts', p.every((x) => x.event.rates.every((r) => r.rateInr >= 500 && r.rateInr <= 2_000_000)));
ok('with four or more transporters, practice leaves one unanswered', practiceAnswers({ ...req, carriers: ['DLV', 'TCI', 'VRL', 'EUR'] }, '2026-12-14', true, T0).length === 3);

// ---- the migration ----
const sql = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
const fn = (name: string) => sql.slice(sql.indexOf(`create function public.${name}(`), sql.indexOf('end $$;', sql.indexOf(`create function public.${name}(`)));
ok('links are made only by contributors and admins, for a request on the log and a transporter on it', /can_write\(team\)/.test(fn('create_rate_request_link')) && /RATE_REQUEST_SET/.test(fn('create_rate_request_link')) && /carriers' \? party/.test(fn('create_rate_request_link')));
ok('the transporter view keeps named fields from the page only', /public\.pick\(view, array\['request', 'carrier'\]\)/.test(fn('create_rate_request_link')));
ok('a link past its deadline is refused when viewed and when answered', /now\(\) > l\.expires_at/.test(fn('rate_request_link_view')) && /now\(\) > l\.expires_at/.test(fn('rate_request_link_answer')));
ok('an answer is written once per link, as RATE_QUOTE_RECEIVED via the link, in the live workspace', /answered_at is not null/.test(fn('rate_request_link_answer')) && /'RATE_QUOTE_RECEIVED'/.test(fn('rate_request_link_answer')) && /'ws', 'live'/.test(fn('rate_request_link_answer')));
ok('the database refuses a request from anyone but an admin', /insert into public\.admin_event_types \(type\) values\s*\('RATE_REQUEST_SET'\)/.test(sql));
done();
