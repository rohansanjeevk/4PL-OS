// The item custody download for a client portal user (#427) against the local Supabase: a portal user gets the
// client-safe record for an order line of their own client's live shipment, with no money in it; another client's
// portal user, a team member and someone with no sign-in are refused.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makeSeal } from '../../src/kernel/chain';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';
import { handleCustody } from '../../server/custody/edge';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

// The planted price is checked as a value, not as digits inside a timestamp or hash.
// Financial keys and words remain forbidden at every nesting level.
const financialWord = /cost|INR|margin|revenue|price/i;
function hasFinancialLeak(value: unknown): boolean {
  if (typeof value === 'string') return financialWord.test(value) || /\b900\b/.test(value);
  if (typeof value === 'number') return value === 900;
  if (Array.isArray(value)) return value.some(hasFinancialLeak);
  if (value && typeof value === 'object') return Object.entries(value).some(([key, item]) => financialWord.test(key) || hasFinancialLeak(item));
  return false;
}

test('the privacy check rejects financial fields and the planted price without matching timestamps', () => {
  expect(hasFinancialLeak({ asOf: 1797885100900, digest: 'aa900bb' })).toBe(false);
  expect(hasFinancialLeak({ record: { cost: 1 } })).toBe(true);
  expect(hasFinancialLeak({ record: { value: 900 } })).toBe(true);
  expect(hasFinancialLeak({ record: { value: '900' } })).toBe(true);
  expect(hasFinancialLeak({ record: { description: 'cost INR 900 a unit' } })).toBe(true);
});

describe.skipIf(!(URL && ANON && SERVICE))('item custody download in the client portal', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const tokens: Record<string, string> = {};
  const env: Env = {};
  const now = Date.now();
  const sid = `PCUS${tag}`;
  const ask = (token: string | null, body: object) =>
    handleCustody(new Request('http://fn.test/custody', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }), env, now).then(async (r) => ({ status: r.status, body: await r.json() }));

  const person = async (name: string, add?: (id: string) => PromiseLike<unknown>) => {
    const email = `custody-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (add) await add(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    tokens[name] = s.data.session!.access_token;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE, SUPABASE_PUBLISHABLE_KEY: ANON });
    const ana = await person('ana');
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Custody ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES', display_name: 'Kestrel buyer' }));
    await person('aur', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'AUR', display_name: 'Aurora buyer' }));
    const p = makePlan(1, 4242, now - 5 * 864e5, 40);
    const plan = { ...p.plan, clientId: 'KES', ref: `4PL-CUS-${tag}`, lines: [{ sku: 'KES-SKU-1', qty: 5, description: 'cost INR 900 a unit', needBy: now, po: 'PO-KES-1' }] };
    const history = [{ ...creationEvent(sid, plan, p.createdAt), ws: 'live' } as KernelEvent];
    const seal = (await makeSeal(sid, history, null, now, 0))!;
    const sealEv = { id: `seal-${tag}`, aggregateId: `chain:${sid}`, shipmentId: sid, type: 'CHAIN_SEALED', seal, occurredAt: now, recordedAt: now, source: 'system', actor: 'u', ws: 'live' } as KernelEvent;
    const w = await ana.from('docs').insert([...history, sealEv].map((e) => ({ team_id: team, collection: 'events', id: `live_${e.id}`, data: { kind: 'event', event: e } })));
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('the client gets the record for their own line, with no money in it', async () => {
    const lines = await ask(tokens.kes, { team, shipment: sid });
    expect(lines).toEqual({ status: 200, body: { lines: [{ line: 1, sku: 'KES-SKU-1', po: 'PO-KES-1' }] } });
    const r = await ask(tokens.kes, { team, shipment: sid, line: 1 });
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['digest', 'record']);
    expect(r.body.record.kind).toBe('4pl-os/item-custody');
    expect(r.body.record.history.status).toBe('intact');
    expect(hasFinancialLeak(r.body)).toBe(false);
  });

  test('another client, a team member and no sign-in are refused', async () => {
    expect((await ask(tokens.aur, { team, shipment: sid, line: 1 })).status).toBe(404);
    expect((await ask(tokens.ana, { team, shipment: sid, line: 1 })).status).toBe(403);
    expect((await ask(null, { team, shipment: sid, line: 1 })).status).toBe(401);
    expect((await ask('not-a-token', { team, shipment: sid, line: 1 })).status).toBe(401);
  });
});
