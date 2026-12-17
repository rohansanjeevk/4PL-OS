// The analytics feed (#37): flat tables built with the app's own metric definitions, live workspace only,
// money for admins only, a client feed that holds one client's shipments and nothing internal, estimates
// labelled, and the Edge Function's sign-in, scope and format rules.
import { ok, done } from './_ok';
import { buildFeed, clientBook, measuresFor, tablesFor, teamBook, toCsv, type Feed, type Table } from '../../src/kernel/feed';
import { buildRows, MEASURE, MEASURES } from '../../src/kernel/metrics';
import { marketCards, matchInvoices, projectAudit } from '../../src/kernel/audit';
import { CLIENTS } from '../../src/kernel/ref';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import { archivedEvents, holdTeam, releaseTeam, withLiveTeam } from '../../server/read/live';
import { handleFeed, parseQuery, parseTime, type FeedKey, type FeedSource } from '../../server/feed/edge';

const D = 864e5,
  now = Date.UTC(2026, 11, 15, 10);

// a book with 90 days of history, written in the live workspace, and a few practice shipments beside it
const shipmentEvents = (i: number, seed: number, live: boolean, historyDays = 90) => {
  const { id, plan, createdAt } = makePlan(i, seed, now, historyDays);
  const out: KernelEvent[] = [creationEvent(id, plan, createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  return out.map((e) => (live ? ({ ...e, ws: 'live' } as KernelEvent) : e));
};
// contracted rates and a client markup, so the money tables have something in them
const t0 = now - 200 * D;
const meta = (id: string) => ({ id, aggregateId: id, shipmentId: '_rates', occurredAt: t0, recordedAt: t0, source: 'manual', actor: 'finance@team.test', ws: 'live' });
const liveEvts: KernelEvent[] = [
  ...marketCards(t0).map((card, i) => ({ ...meta(`rc-${i}`), type: 'RATECARD_PUBLISHED', card }) as unknown as KernelEvent),
  ...CLIENTS.map((c) => ({ ...meta(`cr-${c.id}`), type: 'CLIENT_RATE_SET', rate: { id: `cr-${c.id}`, clientId: c.id, mode: 'any', basis: 'markup', value: 12, ccy: 'INR', validFrom: t0 } }) as unknown as KernelEvent),
];
for (let i = 0; i < 160; i++) liveEvts.push(...shipmentEvents(i, 4242, true));
// and some booked in the last few days, still on their way
for (let i = 160; i < 175; i++) liveEvts.push(...shipmentEvents(i, 4242, true, 5));
const sandboxEvts: KernelEvent[] = [];
for (let i = 0; i < 30; i++) sandboxEvts.push(...shipmentEvents(i, 9191, false).map((e) => ({ ...e, id: `sbx-${e.id}`, shipmentId: `SBX-${e.shipmentId}`, aggregateId: `SBX-${e.aggregateId}` }) as KernelEvent));
const sandboxIds = new Set(sandboxEvts.map((e) => e.shipmentId));

// move the eight earliest delivered in the period into the archive, as compaction does
const liveShips = project(liveEvts, now);
const oldest = [...liveShips.values()]
  .filter((s) => s.actualDelivery && s.actualDelivery >= now - 60 * D)
  .sort((a, b) => a.actualDelivery! - b.actualDelivery!)
  .slice(0, 8)
  .map((s) => s.id);
const archivedSet = new Set(oldest);
const docs: RawDoc[] = [
  { id: 'live', data: { kind: 'batch', events: liveEvts.filter((e) => !archivedSet.has(e.shipmentId)) } },
  { id: 'practice', data: { kind: 'batch', events: sandboxEvts } },
];
const archiveDocs: RawDoc[] = [
  { id: 'arch', data: { events: [...liveEvts.filter((e) => archivedSet.has(e.shipmentId)), ...sandboxEvts.slice(0, 20)] } },
];

const from = now - 60 * D,
  to = now;
const feedFor = (money: boolean, extra: { client?: string } = {}) =>
  withLiveTeam(docs, now, (t) => buildFeed(teamBook(t.events, t.shipments, project(archivedEvents(archiveDocs), now), now), { from, to, now, scope: { kind: 'team', money }, ...extra }));

const admin = feedFor(true);
const viewer = feedFor(false);
const ids = (t?: Table) => new Set((t?.rows ?? []).map((r) => String(r.shipment_id)));
const allText = (f: Feed) => JSON.stringify(f);

// ---------- live workspace only ----------
ok('the feed says it is live and not simulated', admin.meta.workspace === 'live' && admin.meta.simulated === false);
ok('no practice shipment enters any table', ![...Object.values(admin.tables)].some((t) => t!.rows.some((r) => sandboxIds.has(String(r.shipment_id)))) && !allText(admin).includes('SBX-'));
ok('archived shipments are still in the figures', [...archivedSet].some((id) => ids(admin.tables.shipments).has(id)), `${[...archivedSet].filter((id) => ids(admin.tables.shipments).has(id)).length} of 8`);

// ---------- the same figures as the app ----------
// the app's Explore view: buildRows over live and archived shipments with the kernel's book
const appRows = withLiveTeam(docs, now, (t) => {
  const b = teamBook(t.events, t.shipments, project(archivedEvents(archiveDocs), now), now);
  return buildRows({ from, to }, [...b.archived.values(), ...b.shipments.values()], b.exceptions, b.contractFor, b.orders, b.loads, b.revenueOf, b.recoveredOf);
});
const all = (f: Feed, id: string) => f.tables.measures!.rows.find((r) => r.measure_id === id && r.period === 'all')!;
ok('the period holds enough delivered shipments to test', appRows.length >= 40, String(appRows.length));
for (const m of MEASURES) {
  const want = m.calc(appRows);
  const got = all(admin, m.id);
  const same = (a: unknown, b: number | null | undefined) => (b == null || !Number.isFinite(b) ? a == null : typeof a === 'number' && Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-9));
  ok(`${m.name}: the feed's value is the app's`, same(got?.value, want.value) && got?.n === want.n && same(got?.low, want.lo) && same(got?.high, want.hi), `${got?.value} vs ${want.value}`);
}
const shipRows = admin.tables.shipments!.rows;
const delivered = shipRows.filter((r) => r.on_time != null);
ok('every delivered row in the shipments table is a row the measures rest on', delivered.length === appRows.length);
ok('the on-time rate rebuilt from the rows matches the measure', Math.abs(delivered.filter((r) => r.on_time).length / delivered.length - Number(all(admin, 'onTime').value)) < 1e-6);
const co2 = admin.tables.emissions!.rows.reduce((a, r) => a + Number(r.co2e_kg), 0);
ok('emissions per shipment add up to the emissions measure', Math.abs(co2 - Number(all(admin, 'co2').value)) < 0.01 * admin.tables.emissions!.rows.length, `${co2} vs ${all(admin, 'co2').value}`);
const excSum = delivered.reduce((a, r) => a + Number(r.exceptions), 0);
ok('exceptions per shipment rebuilt from the rows matches the measure', Math.abs(excSum / delivered.length - Number(all(admin, 'exceptions').value)) < 1e-6);
const months = admin.tables.measures!.rows.filter((r) => r.measure_id === 'shipments' && r.period !== 'all');
ok('monthly counts add up to the whole period', months.length >= 2 && months.reduce((a, r) => a + Number(r.value), 0) === all(admin, 'shipments').value, months.map((r) => `${r.period}:${r.value}`).join(' '));
ok('a month is named YYYY-MM, as the rows are', months.every((r) => /^\d{4}-\d{2}$/.test(String(r.period))) && delivered.every((r) => /^\d{4}-\d{2}$/.test(String(r.month_delivered))));
ok('shipments still in transit are listed without a result', shipRows.some((r) => r.delivered_at == null && r.on_time == null && r.delay_h == null));
ok('legs and milestones cover the listed shipments', [...ids(admin.tables.legs)].every((id) => ids(admin.tables.shipments).has(id)) && ids(admin.tables.milestones).size === ids(admin.tables.shipments).size);
ok('times are ISO 8601 in UTC', shipRows.every((r) => r.created_at == null || /Z$/.test(String(r.created_at))));

// ---------- money: admins only ----------
const money = /cost|revenue|margin|recovered|_inr\b/i;
ok('an admin feed carries costs', !!admin.tables.costs && admin.tables.costs.rows.length === appRows.length);
const priced = admin.tables.costs!.rows.filter((r) => r.cost_inr != null);
const costM = all(admin, 'cost');
ok('costs per shipment add up to the freight cost measure', costM.value == null ? priced.length === 0 : Math.abs(priced.reduce((a, r) => a + Number(r.cost_inr), 0) - Number(costM.value)) < 0.01 * priced.length + 1e-6);
ok('the fixture prices most shipments, on both sides', priced.length > appRows.length / 2 && admin.tables.costs!.rows.some((r) => r.revenue_inr != null), `${priced.length} of ${appRows.length}`);
const revM = all(admin, 'revenue');
const revRows = admin.tables.costs!.rows.filter((r) => r.revenue_inr != null);
ok('revenue per shipment adds up to the revenue measure', Math.abs(revRows.reduce((a, r) => a + Number(r.revenue_inr), 0) - Number(revM.value)) < 0.01 * revRows.length + 1e-6);
ok('a contract for a shipment the audit does not hold is none, not an error', (() => {
  const c = matchInvoices(projectAudit([], new Map(), new Map())).contractFor('ARCHIVED-1', 1);
  return c.source === 'none' && c.expected.length === 0;
})());
ok('a member who is not an admin gets no costs table', !viewer.tables.costs && !tablesFor({ kind: 'team', money: false }).includes('costs'));
ok('and no money measure or definition', !viewer.tables.measures!.rows.some((r) => MEASURE[String(r.measure_id)].internal) && !viewer.tables.definitions!.rows.some((r) => MEASURE[String(r.measure_id)].internal));
ok('and no money column anywhere', Object.values(viewer.tables).every((t) => t!.columns.every((c) => !money.test(c.name))));
ok('and a note saying why', viewer.meta.notes.some((n) => /admin/.test(n)) && viewer.meta.scope === 'team' && admin.meta.scope === 'admin');

// ---------- estimates labelled ----------
ok('emissions rows are marked as estimates', admin.tables.emissions!.rows.every((r) => r.estimate === true));
ok('the emission measures are marked as estimates, and only they', admin.tables.measures!.rows.every((r) => r.estimate === (r.measure_id === 'co2' || r.measure_id === 'intensity')));
ok('definitions say which are estimates', admin.tables.definitions!.rows.filter((r) => r.estimate).map((r) => r.measure_id).sort().join() === 'co2,intensity');
ok('every measure in the feed has its definition', admin.tables.definitions!.rows.length === MEASURES.length && admin.tables.definitions!.rows.every((r) => r.definition === MEASURE[String(r.measure_id)].definition));
ok('a rate is a share from 0 to 1 and says so', all(admin, 'onTime').unit === 'share (0 to 1)' && Number(all(admin, 'onTime').value) <= 1);

// ---------- a team feed narrowed to one client is still internal ----------
const someClient = String(delivered[0].client_id);
const narrowed = feedFor(true, { client: someClient });
ok('a team feed can be narrowed to one client', narrowed.tables.shipments!.rows.length > 0 && narrowed.tables.shipments!.rows.every((r) => r.client_id === someClient));

// ---------- a client feed ----------
// the client-safe copy: creations and steps of one client's live shipments (server: client_events)
const copy = liveEvts.filter((e) => ['SHIPMENT_CREATED', 'MILESTONE', 'POD_UPLOADED'].includes(e.type));
const clientFeed = (() => {
  holdTeam('test', []);
  try {
    return buildFeed(clientBook(copy, someClient, now), { from, to, now, scope: { kind: 'client', clientId: someClient } });
  } finally {
    releaseTeam();
  }
})();
const cTables = Object.values(clientFeed.tables).map((t) => t!);
ok('a client feed holds only that client’s shipments', clientFeed.tables.shipments!.rows.length > 0 && clientFeed.tables.shipments!.rows.every((r) => r.client_id === someClient));
ok('and every other table only those shipments', cTables.every((t) => t.rows.every((r) => r.shipment_id == null || ids(clientFeed.tables.shipments).has(String(r.shipment_id)))));
ok('no money table, column or measure in a client feed', !clientFeed.tables.costs && cTables.every((t) => t.columns.every((c) => !money.test(c.name))) && !clientFeed.tables.measures!.rows.some((r) => MEASURE[String(r.measure_id)].internal));
ok('no exceptions in a client feed: they are the team’s work', !clientFeed.tables.exceptions && !clientFeed.tables.shipments!.columns.some((c) => c.name === 'exceptions') && !measuresFor({ kind: 'client', clientId: 'X' }).some((m) => m.id === 'exceptions'));
ok('a client feed says what it is worked out from', clientFeed.meta.scope === 'client' && clientFeed.meta.clientId === someClient && clientFeed.meta.notes.some((n) => /portal/.test(n)));
ok('a client feed names no other client', !allText(clientFeed).includes(`"client_id":"${String(delivered.find((r) => r.client_id !== someClient)?.client_id ?? '§')}"`));

// ---------- CSV ----------
const csvT: Table = {
  name: 'shipments',
  description: '',
  columns: [
    { name: 'a', type: 'text', description: '' },
    { name: 'b', type: 'number', description: '' },
    { name: 'c', type: 'text', description: '' },
  ],
  rows: [
    { a: 'plain', b: -3.5, c: null },
    { a: 'has, comma', b: 2, c: 'says "hi"' },
    { a: '=HYPERLINK("x")', b: 0, c: '+91 22' },
  ],
};
const csv = toCsv(csvT);
ok('CSV has a header and one line per row', csv.split('\r\n').filter(Boolean).length === 4 && csv.startsWith('a,b,c\r\n'));
ok('CSV quotes commas and quotes', csv.includes('"has, comma",2,"says ""hi"""'));
ok('CSV keeps negative numbers as numbers and empty as empty', csv.includes('plain,-3.5,\r\n'));
ok('CSV keeps text a spreadsheet would run as text', csv.includes(`"'=HYPERLINK(""x"")",0,'+91 22`));
ok('the whole shipments table converts', toCsv(admin.tables.shipments!).split('\r\n').filter(Boolean).length === shipRows.length + 1);

// ---------- the query ----------
ok('a day is UTC midnight', parseTime('2026-11-01') === Date.UTC(2026, 10, 1));
ok('an ISO time is read as given', parseTime('2026-11-01T05:30:00+05:30') === Date.UTC(2026, 10, 1));
ok('anything else is not a time', parseTime('yesterday') == null && parseTime('1700000000000') == null);
const pq = (s: string) => parseQuery(new URL(`https://x.test/feed?${s}`), now);
const dflt = pq('');
ok('the default period is the last 90 days', typeof dflt !== 'string' && dflt.to === now && dflt.from === now - 90 * D && dflt.format === 'json' && dflt.scope === 'team');
ok('from must come before to', typeof pq('from=2026-12-01&to=2026-11-01') === 'string');
ok('a period over two years is refused', typeof pq('from=2023-01-01&to=2026-01-01') === 'string');
ok('CSV needs a table', typeof pq('format=csv') === 'string' && typeof pq('format=csv&table=legs') !== 'string');
ok('unknown tables, modes and scopes are refused', typeof pq('table=margins') === 'string' && typeof pq('mode=rail') === 'string' && typeof pq('scope=all') === 'string');
ok('a team id must look like one', typeof pq('team=abc') === 'string');

// ---------- the Edge Function ----------
const TEAM = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const people: Record<string, { teams: { team_id: string; role: 'viewer' | 'contributor' | 'admin' }[]; portals: { team_id: string; client_id: string }[] }> = {
  ana: { teams: [{ team_id: TEAM, role: 'admin' }], portals: [] },
  vik: { teams: [{ team_id: TEAM, role: 'viewer' }], portals: [] },
  kes: { teams: [], portals: [{ team_id: TEAM, client_id: someClient }] },
  two: { teams: [{ team_id: TEAM, role: 'viewer' }, { team_id: OTHER, role: 'viewer' }], portals: [] },
  out: { teams: [], portals: [] },
};
const asked: string[] = [];
const fk = (c: string) => `fk_${c.repeat(43)}`;
const keys: Record<string, FeedKey> = {
  [fk('a')]: { team_id: TEAM, scope: 'team_money', client_id: null },
  [fk('b')]: { team_id: TEAM, scope: 'team', client_id: null },
  [fk('c')]: { team_id: TEAM, scope: 'client', client_id: someClient },
};
const fake: FeedSource = {
  user: async (t) => (people[t] ? t : null),
  memberships: async (t) => people[t].teams,
  clientMemberships: async (t) => people[t].portals,
  teamDocs: async (t, team, c) => {
    asked.push(`docs:${t}:${c}`);
    return team === TEAM ? (c === 'events' ? docs : archiveDocs) : [];
  },
  clientEvents: async (t, team, client) => {
    asked.push(`client:${t}:${client}`);
    return team === TEAM ? copy.filter((e) => e.type !== 'SHIPMENT_CREATED' || (e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan.clientId === client) : [];
  },
  feedKey: async (k) => keys[k] ?? null,
  keyTeamDocs: async (k, c) => {
    asked.push(`keydocs:${k.slice(0, 6)}:${c}`);
    if (keys[k]?.scope === 'client') throw new Error('a client key reads only its client feed');
    return c === 'events' ? docs : archiveDocs;
  },
  keyClientEvents: async (k, client) => {
    asked.push(`keyclient:${k.slice(0, 6)}:${client}`);
    if (keys[k]?.scope === 'client' && keys[k]?.client_id !== client) throw new Error('a client key reads only its own client');
    return copy.filter((e) => e.type !== 'SHIPMENT_CREATED' || (e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan.clientId === client);
  },
};
const call = async (who: string | null, qs: string, method = 'GET') => {
  const r = await handleFeed(new Request(`https://x.test/functions/v1/feed?${qs}`, { method, headers: who ? { authorization: `Bearer ${who}` } : {} }), {}, now, fake);
  const text = await r.text();
  let body: { ok?: boolean; reason?: string; meta?: Feed['meta']; tables?: Feed['tables']; table?: Table } = {};
  try {
    body = JSON.parse(text);
  } catch {
    /* CSV */
  }
  return { status: r.status, type: r.headers.get('content-type') ?? '', disp: r.headers.get('content-disposition') ?? '', text, body };
};
const range = `from=${new Date(from).toISOString()}&to=${new Date(to).toISOString()}`;

await (async () => {
  const none = await call(null, range);
  ok('no sign-in, no feed', none.status === 401 && !!none.body.reason);
  ok('a token nobody signed in with gets no feed', (await call('stranger', range)).status === 401);
  ok('someone on no team gets no feed', (await call('out', range)).status === 400);
  ok('someone on two teams is asked which', (await call('two', range)).status === 400);
  ok('someone asking for a team they are not on is refused', (await call('ana', `${range}&team=${OTHER}`)).status === 403);
  ok('only GET', (await call('ana', range, 'POST')).status === 405);
  ok('a bad query says what is wrong', (await call('ana', 'from=soon')).status === 400);

  const a = await call('ana', range);
  ok('an admin gets the whole feed, money included', a.status === 200 && a.body.meta?.scope === 'admin' && !!a.body.tables?.costs && /application\/json/.test(a.type));
  ok('the served feed is the same as the one built here', JSON.stringify(a.body.tables?.measures) === JSON.stringify(admin.tables.measures));
  ok('read with the caller’s own sign-in', asked.includes('docs:ana:events') && asked.includes('docs:ana:archive'));
  const v = await call('vik', range);
  ok('a viewer gets the feed without money', v.status === 200 && v.body.meta?.scope === 'team' && !v.body.tables?.costs);
  ok('a viewer asking for costs is refused', (await call('vik', `${range}&table=costs`)).status === 403);

  const c = await call('kes', range);
  ok('a portal user gets their own client’s feed', c.status === 200 && c.body.meta?.scope === 'client' && c.body.meta.clientId === someClient && !c.body.tables?.costs && !c.body.tables?.exceptions);
  ok('from the client-safe copy, never the team’s documents', asked.includes(`client:kes:${someClient}`) && !asked.some((x) => x.startsWith('docs:kes')));
  ok('a portal user asking for another client is refused', (await call('kes', `${range}&client=ZZZ`)).status === 403);
  ok('a portal user asking for exceptions is refused', (await call('kes', `${range}&table=exceptions`)).status === 403);
  const p = await call('ana', `${range}&scope=client&client=${someClient}`);
  ok('a team member can see what a client would get', p.status === 200 && p.body.meta?.scope === 'client' && !p.body.tables?.costs);
  ok('a preview needs the client', (await call('ana', `${range}&scope=client`)).status === 400);

  const csvR = await call('ana', `${range}&table=shipments&format=csv`);
  ok('a table comes as CSV to download', csvR.status === 200 && /text\/csv/.test(csvR.type) && /filename="4pl-os-shipments-/.test(csvR.disp) && csvR.text.startsWith('shipment_id,ref,client_id'));
  const one = await call('vik', `${range}&table=legs`);
  ok('one table comes as JSON with the meta', one.status === 200 && one.body.table?.name === 'legs' && !!one.body.meta && !one.body.tables);
  ok('no practice data in anything served', ![a, v, c, p, csvR].some((r) => r.text.includes('SBX-')));
  let free = true;
  try {
    holdTeam('after', []);
  } catch {
    free = false;
  } finally {
    releaseTeam();
  }
  ok('team settings are let go after every request', free);
  const broken = await handleFeed(new Request(`https://x.test/feed?${range}`, { headers: { authorization: 'Bearer ana' } }), {}, now, { ...fake, teamDocs: async () => { throw new Error('docs 500 eyJhbGciOiJIUzI1NiJ9.secret'); } });
  const bb = (await broken.json()) as { reason: string };
  ok('a failure comes back as a reason, without a key', broken.status === 500 && /docs 500/.test(bb.reason) && !/eyJ/.test(bb.reason));
  // ---------- feed keys (#173) ----------
  const km = await call(fk('a'), range);
  ok('a team key with money gets what an admin gets', km.status === 200 && km.body.meta?.scope === 'admin' && JSON.stringify(km.body.tables?.measures) === JSON.stringify(admin.tables.measures));
  ok('read through the key, not a sign-in', asked.includes('keydocs:fk_aaa:events') && asked.includes('keydocs:fk_aaa:archive'));
  const kt = await call(fk('b'), range);
  ok('a team key without money gets no costs', kt.status === 200 && kt.body.meta?.scope === 'team' && !kt.body.tables?.costs);
  ok('a team key without money asking for costs is refused', (await call(fk('b'), `${range}&table=costs`)).status === 403);
  const kc = await call(fk('c'), range);
  ok('a client key gets its client’s feed, no money, no exceptions', kc.status === 200 && kc.body.meta?.scope === 'client' && kc.body.meta.clientId === someClient && !kc.body.tables?.costs && !kc.body.tables?.exceptions);
  ok('a client key reads only the client-safe copy', asked.includes(`keyclient:fk_ccc:${someClient}`) && !asked.some((x) => x.startsWith('keydocs:fk_ccc')));
  ok('a client key asking for another client is refused', (await call(fk('c'), `${range}&client=ZZZ`)).status === 403);
  ok('a client key asking for team scope still gets only its client', (await call(fk('c'), `${range}&scope=team`)).body.meta?.scope === 'client');
  ok('a client key asking for exceptions is refused', (await call(fk('c'), `${range}&table=exceptions`)).status === 403);
  ok('a key for another team is refused', (await call(fk('a'), `${range}&team=${OTHER}`)).status === 403);
  ok('an unknown, revoked or expired key gets 401', (await call(fk('z'), range)).status === 401);
  ok('a malformed key gets 401 without a lookup', (await call('fk_short', range)).status === 401);
  const kb = await handleFeed(new Request(`https://x.test/feed?${range}`, { headers: { authorization: `Bearer ${fk('a')}` } }), {}, now, { ...fake, keyTeamDocs: async () => { throw new Error(`docs 500 ${fk('a')}`); } });
  const kbb = (await kb.json()) as { reason: string };
  ok('a failure never repeats the key', kb.status === 500 && !kbb.reason.includes('aaaaaaaa'));
  ok('not configured says so', (await handleFeed(new Request('https://x.test/feed'), {}, now)).status === 503);
  done();
})();
