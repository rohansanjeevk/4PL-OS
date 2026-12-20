// The MCP connector (#23): no token gets 401 with where to sign in; the metadata names Supabase Auth; initialize,
// tools/list and tools/call follow JSON-RPC; a team member finds shipments and lists exceptions from the live
// workspace only; a client user sees only their own client and no exceptions; nothing shows money; a person on two
// teams is asked which. A stand-in data source, no network.
import { ok, done } from './_ok';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { portalEvents } from '../../src/kernel/portal';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent } from '../../src/kernel/types';
import { handleMcp, resourceMetadata } from '../../server/mcp/mcp';
import type { FeedSource } from '../../server/feed/edge';

const now = Date.UTC(2026, 11, 20, 8);
const T1 = '11111111-1111-1111-1111-111111111111';
const T2 = '22222222-2222-2222-2222-222222222222';
const book = (i: number, clientId: string, sandbox = false) => {
  const ws = sandbox ? undefined : 'live';
  const p = makePlan(i, 2323, now, 30);
  const id = `M${clientId}${i}${ws ? '' : 'S'}`;
  const out: KernelEvent[] = [creationEvent(id, { ...p.plan, clientId, ref: `4PL-2612-${clientId}${i}${ws ? '' : 'S'}` }, p.createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let k = 0; k < 3; k++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  return out.map((e) => (ws ? ({ ...e, ws }) : e) as KernelEvent);
};
const live = [...[1, 2, 3].flatMap((i) => book(i, 'KES')), ...[4, 5].flatMap((i) => book(i, 'AUR'))];
const practice = book(9, 'KES', true);
const docs: RawDoc[] = [...live, ...practice].map((e) => ({ id: `events/${e.id}`, data: { kind: 'event', event: e } }) as unknown as RawDoc);

const people: Record<string, { teams: { team_id: string; role: 'viewer' | 'contributor' | 'admin' }[]; portals: { team_id: string; client_id: string }[] }> = {
  'tok-ana': { teams: [{ team_id: T1, role: 'viewer' }], portals: [] },
  'tok-kes': { teams: [], portals: [{ team_id: T1, client_id: 'KES' }] },
  'tok-two': { teams: [{ team_id: T1, role: 'admin' }, { team_id: T2, role: 'admin' }], portals: [] },
};
const src: FeedSource = {
  user: async (t) => (people[t] ? t : null),
  memberships: async (t) => people[t].teams,
  clientMemberships: async (t) => people[t].portals,
  teamDocs: async (_t, team, c) => (c === 'events' && team === T1 ? docs : []),
  clientEvents: async (_t, team, c) => (team === T1 && c === 'KES' ? portalEvents(live).filter((e) => e.shipmentId.startsWith('MKES')) : []),
  feedKey: async () => null,
  keyTeamDocs: async () => [],
  keyClientEvents: async () => [],
};
const env = { SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'pk' };
let n = 0;
const rpc = async (token: string | null, method: string, params?: unknown, given?: number | null) => {
  const id = given === null ? undefined : (given ?? ++n);
  const r = await handleMcp(new Request('https://ops.example.com/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: '2.0', ...(id === undefined ? {} : { id }), method, params }) }), env, now, src);
  return { status: r.status, headers: r.headers, body: r.status === 202 ? null : await r.json() };
};
const call = async (token: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await rpc(token, 'tools/call', { name, arguments: args });
  return { text: r.body.result?.content?.[0]?.text as string, isError: r.body.result?.isError as boolean, r };
};

const none = await rpc(null, 'initialize', { protocolVersion: '2025-06-18' });
ok('no token: 401 with where to sign in', none.status === 401 && /resource_metadata="https:\/\/ops\.example\.com\/\.well-known\/oauth-protected-resource"/.test(none.headers.get('www-authenticate') ?? ''));
const bad = await rpc('nope', 'tools/list');
ok('a token that is not valid: 401 too', bad.status === 401 && /invalid_token/.test(bad.headers.get('www-authenticate') ?? ''));
const meta = await (await handleMcp(new Request('https://ops.example.com/.well-known/oauth-protected-resource'), env, now, src)).json();
ok('the metadata names this server and Supabase Auth', meta.resource === 'https://ops.example.com/api/mcp' && meta.authorization_servers[0] === 'https://proj.supabase.co/auth/v1' && JSON.stringify(meta) === JSON.stringify(resourceMetadata('https://ops.example.com', 'https://proj.supabase.co/')));
const suffixed = await handleMcp(new Request('https://ops.example.com/.well-known/oauth-protected-resource/api/mcp'), env, now, src);
ok('and at the address with the resource path after it', suffixed.status === 200);

const init = await rpc('tok-ana', 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
ok('initialize answers with the version asked for and the tools capability', init.body.result.protocolVersion === '2025-06-18' && !!init.body.result.capabilities.tools && init.body.result.serverInfo.name === '4pl-os');
ok('an unknown version gets the newest', (await rpc('tok-ana', 'initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion === '2025-06-18');
ok('a notification gets 202 and no body', (await rpc('tok-ana', 'notifications/initialized', undefined, null)).status === 202);
const list = await rpc('tok-ana', 'tools/list');
const names = list.body.result.tools.map((t: { name: string }) => t.name);
ok('four read-only tools are listed', names.join() === 'find_shipment,list_exceptions,forecast_delivery,client_week' && list.body.result.tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint));
ok('an unknown method is a JSON-RPC error', (await rpc('tok-ana', 'resources/list')).body.error.code === -32601);
ok('ping', JSON.stringify((await rpc('tok-ana', 'ping')).body.result) === '{}');

// a team member
const f = await call('tok-ana', 'find_shipment', { query: '4PL-2612-KES1' });
ok('a team member finds a shipment, with its client and forecast', !f.isError && /4PL-2612-KES1/.test(f.text) && /Kestrel/.test(f.text) && /forecast|delivered/.test(f.text), f.text);
const all = await call('tok-ana', 'find_shipment', { query: 'Kestrel' });
ok('by client name, live shipments only: practice data never shows', /3 live shipments/.test(all.text) && !/KES9S/.test(all.text), all.text.slice(0, 900));
const fc = await call('tok-ana', 'forecast_delivery', { shipment: '4PL-2612-AUR4' });
ok('a forecast says it is one', /4PL-2612-AUR4/.test(fc.text) && (/forecast/.test(fc.text) || /was delivered/.test(fc.text)), fc.text);
const ex = await call('tok-ana', 'list_exceptions', {});
ok('a team member gets the exception list', !ex.isError && /open exception|No open exceptions/.test(ex.text), ex.text);
const wk = await call('tok-ana', 'client_week', { client: 'KES' });
ok("a client's week names the client and the live workspace", /Kestrel Home Appliances/.test(wk.text) && /live workspace/.test(wk.text), wk.text);
ok('no answer shows money', ![f, all, fc, ex, wk].some((x) => /₹|INR|\bcost\b|revenue|margin/i.test(x.text)));

// a client user
const kf = await call('tok-kes', 'find_shipment', { query: '4PL-2612' });
ok('a client user sees only their own shipments, without the client column', /4PL-2612-KES/.test(kf.text) && !/AUR/.test(kf.text) && !/Kestrel/.test(kf.text), kf.text);
const ka = await call('tok-kes', 'find_shipment', { query: '4PL-2612-AUR4' });
ok("another client's shipment does not exist for them", /No live shipment/.test(ka.text));
ok('a client user gets no exception list', /not shared here/.test((await call('tok-kes', 'list_exceptions', {})).text));
const kw = await call('tok-kes', 'client_week', { client: 'AUR' });
ok("a client's week is always their own", /Kestrel/.test(kw.text) && !/Aurum/.test(kw.text), kw.text);

// two teams
const two = await call('tok-two', 'find_shipment', { query: 'x' });
ok('a person on two teams is asked which', two.isError && /pass "team"/.test(two.text));
ok('and with a team named, it answers', /4PL-2612-KES1/.test((await call('tok-two', 'find_shipment', { query: '4PL-2612-KES1', team: T1 })).text));
ok('an unknown tool is an error', (await rpc('tok-ana', 'tools/call', { name: 'delete_everything', arguments: {} })).body.error.code === -32602);
ok('a GET opens no stream', (await handleMcp(new Request('https://ops.example.com/api/mcp'), env, now, src)).status === 405);
ok('not set up without Supabase', (await handleMcp(new Request('https://x/api/mcp', { method: 'POST', body: '{}' }), {})).status === 503);
done();
