// The marketplace (#503): request, listing and quote checks, which listings a request fits, the side-by-side
// comparison, this team's own log, practice quotes, and the database rules kept in step with the code.
import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { compare, fits, listingErrors, practiceQuotes, projectMarket, quoteErrors, requestErrors, requestId, type MarketQuote, type MarketRequest } from '../../src/kernel/marketplace';
import { ADMIN_ONLY, allows } from '../../src/kernel/roles';
import { PORTAL_EVENT_TYPES } from '../../src/kernel/portal';

const D = 864e5;
const now = Date.parse('2026-12-20T06:00:00Z');
const r: MarketRequest = { id: requestId('North road', now), title: 'North road contract', lanes: [{ from: 'Delhi', to: 'Mumbai', mode: 'road', volume: 10, unit: 'trips', per: 'week' }, { from: 'Nhava Sheva', to: 'Rotterdam', mode: 'ocean', volume: 4, unit: 'containers', per: 'month' }], starts: '2027-01-01', ends: '2027-03-31', kind: 'contract', needs: '', closesAt: now + 14 * D };
ok('a sound request passes', requestErrors(r).length === 0);
ok('a request id is mr_ and stable', /^mr_[a-z0-9]{6,}$/.test(r.id) && r.id === requestId('North road', now));
ok('a request needs a title, lanes, places, volumes and dates in order', requestErrors({ ...r, title: 'x', lanes: [], ends: '2026-01-01' }).length === 3 && requestErrors({ ...r, lanes: [{ ...r.lanes[0], from: '', volume: 0 }] }).length === 2);
ok('a listing needs a name and a mode', listingErrors({ name: 'A', modes: [], regions: [], lanes: [], published: '', active: true }).length === 2);
ok('a listing fits a request by mode, only while active', fits({ modes: ['ocean'], active: true }, r) && !fits({ modes: ['air'], active: true }, r) && !fits({ modes: ['road'], active: false }, r));
ok('a quote prices lanes on the request, once each, with sane rates and transit', quoteErrors([{ lane: 0, rateInr: 40000, unit: 'trip', transitDays: 3 }], r).length === 0 && quoteErrors([{ lane: 5, rateInr: 1, unit: 'trip', transitDays: 3 }], r).length === 1 && quoteErrors([{ lane: 0, rateInr: 0, unit: 'trip', transitDays: 0 }], r).length === 2 && quoteErrors([{ lane: 0, rateInr: 5, unit: 'trip', transitDays: 3 }, { lane: 0, rateInr: 5, unit: 'trip', transitDays: 3 }], r).length === 1 && quoteErrors([], r).length === 1);

const q = (provider: string, version: number, rate: number, days: number, validTo = now + D): MarketQuote => ({ id: `mq_${provider}${version}`, requestId: r.id, provider, lines: [{ lane: 0, rateInr: rate, unit: 'trip', transitDays: days }], validTo, version, at: now });
const c = compare(r, [q('A', 1, 50000, 3), q('A', 2, 45000, 3), q('B', 1, 47000, 2), q('C', 1, 30000, 1, now - 1)], now);
ok('the latest version from each provider is compared', c.providers.join() === 'A,B' && c.rows[0].cells.find((x) => x.provider === 'A')?.rateInr === 45000);
ok('the lowest rate and the fastest transit are marked', c.rows[0].cells.find((x) => x.provider === 'A')?.lowest === true && c.rows[0].cells.find((x) => x.provider === 'B')?.fastest === true);
ok('expired quotes are named, not compared', c.expired.join() === 'C');
ok('a lane nobody quoted has no cells', c.rows[1].cells.length === 0);
ok('one quote alone is not marked lowest', compare(r, [q('A', 1, 1, 1)], now).rows[0].cells[0].lowest === false);

const ev = (e: object, at = now) => ({ ...e, recordedAt: at }) as { type: string; recordedAt: number };
const pq = practiceQuotes(r, now);
ok('practice quotes come from two simulated providers, for every lane, and say so', pq.length === 2 && pq.every((e) => e.quote.sample && /simulated/.test(e.quote.provider) && e.quote.lines.length === 2 && quoteErrors(e.quote.lines, r).length === 0));
const st = projectMarket([ev({ type: 'MARKET_REQUEST_POSTED', request: r, sample: true }), ...pq.map((e) => ev(e)), ev({ type: 'MARKET_QUOTE_RECEIVED', quote: { ...q('X', 1, 1, 1), requestId: 'mr_other' } }), ev({ type: 'MARKET_QUOTE_RECEIVED', quote: { ...q('Y', 1, 1, 1), lines: [{ lane: 9, rateInr: 1, unit: 'trip', transitDays: 1 }] } }), ev({ type: 'MARKET_REQUEST_CLOSED', requestId: r.id })]);
ok('the log gives the request, its quotes and its state', st.requests.get(r.id)?.closed === true && st.requests.get(r.id)?.sample === true && st.received.get(r.id)?.length === 2);
ok('a quote for an unknown request, or for a lane not on it, is ignored', !st.received.has('mr_other') && !st.received.get(r.id)!.some((x) => x.provider === 'Y'));
ok('the listing is admin only; requests and quotes are for contributors', ADMIN_ONLY.has('MARKET_LISTING_SET') && allows('contributor', 'MARKET_REQUEST_POSTED') && allows('contributor', 'MARKET_QUOTE_SENT'));
ok('no marketplace event reaches the client portal', !(PORTAL_EVENT_TYPES as readonly string[]).some((t) => t.startsWith('MARKET_')));

const sql = readFileSync(new URL('../../supabase/migrations/20261222050000_marketplace.sql', import.meta.url), 'utf8');
ok('every marketplace table has row-level security', ['market_listings', 'market_requests', 'market_quotes'].every((t) => sql.includes(`alter table public.${t} enable row level security;`)));
ok('no table has a write policy: functions write', !/for (insert|update|delete|all)/.test(sql));
ok('a quote is read only by the quoting team and the asking team', /a quote is read by the quoting team and the asking team/.test(sql) && /public\.role_in\(team_id\) is not null\s+or exists \(select 1 from public\.market_requests r where r\.id = request_id and public\.role_in\(r\.team_id\) is not null\)/.test(sql));
ok('posting goes through the walls', /gate := public\.market_gate\(team, tax, company\)/.test(sql));
ok('a team cannot quote on its own request, nor without a fitting listing', /cannot quote on its own request/.test(sql) && /l\.modes && r\.modes/.test(sql));
ok('the shipper sees the provider by its listing name, never its team', /'provider', left\(l\.listing ->> 'name', 80\)/.test(sql) && !/'teamId'|'team_id', team/.test(sql.slice(sql.indexOf('MARKET_QUOTE_RECEIVED'))));

done();
