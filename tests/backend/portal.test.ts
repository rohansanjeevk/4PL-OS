// The client portal (#12) against the local Supabase: what the page reads, through the same provider calls
// the browser makes. A client user finds their own organisation and reads only their client's live copy of
// the log; a team member is not a portal user but may read the copy to preview it; anyone else reads nothing.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';
import { clientEvents, clientMemberships } from '../../src/kernel/providers/supabase';
import { portalView } from '../../src/kernel/portal';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('the client portal reads only its own client’s copy', () => {
  let admin: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const as: Record<string, SupabaseClient> = {};
  const now = Date.now();
  const ids = { KES: new Set<string>(), AUR: new Set<string>(), sandbox: new Set<string>() };

  const book = (i: number, clientId: 'KES' | 'AUR', live: boolean) => {
    const p = makePlan(i, 6262, now, 40);
    const id = `P${clientId}${i}${tag}${live ? '' : 'sbx'}`;
    const out: KernelEvent[] = [creationEvent(id, { ...p.plan, clientId }, p.createdAt)];
    let st = project(out, now).get(id)!;
    const posted = new Set<string>();
    for (let pass = 0; pass < 3; pass++) {
      const due = dueEvents(st, posted, now);
      if (!due.length) break;
      for (const e of due) posted.add(e.id);
      out.push(...due);
      st = project(out, now).get(id)!;
    }
    (live ? ids[clientId] : ids.sandbox).add(id);
    return out.map((e) => ({ ...e, id: `${e.id}-${tag}`, ...(live ? { ws: 'live' } : {}) }) as KernelEvent);
  };

  const person = async (name: string, add?: (id: string) => PromiseLike<unknown>) => {
    const email = `portal-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    if (add) await add(u.data.user.id);
    const c = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await c.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    as[name] = c;
    return c;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const ana = await person('ana');
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Portal ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    await person('kes', (id) => admin.from('client_members').insert({ team_id: team, user_id: id, client_id: 'KES', display_name: 'Kestrel buyer' }));
    await person('out');
    const events = [...[1, 2, 3].flatMap((i) => book(i, 'KES', true)), ...[4, 5].flatMap((i) => book(i, 'AUR', true)), ...book(6, 'KES', false)];
    const w = await ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
    if (w.error) throw w.error;
  }, 90_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a client user finds their one organisation; a team member and a stranger find none', async () => {
    expect(await clientMemberships(as.kes)).toEqual([{ teamId: team, clientId: 'KES', displayName: 'Kestrel buyer' }]);
    expect(await clientMemberships(as.ana)).toEqual([]);
    expect(await clientMemberships(as.out)).toEqual([]);
  });

  test('a client user reads their own live shipments, and nothing else', async () => {
    const evs = await clientEvents(as.kes, team, 'KES');
    const sids = new Set(evs.map((e) => e.shipmentId));
    expect([...ids.KES].every((id) => sids.has(id))).toBe(true);
    expect([...sids].every((id) => ids.KES.has(id))).toBe(true);
    expect(evs.every((e) => e.ws === 'live')).toBe(true);
    expect(JSON.stringify(evs)).not.toMatch(/"(cost|revenue|margin|rate|amount|price)[A-Za-z_]*"\s*:/i);
    const v = portalView(evs, 'KES', now);
    expect(new Set(v.rows.map((r) => r.id))).toEqual(ids.KES);
  });

  test('another client’s copy reads as empty for them, as does paging', async () => {
    expect(await clientEvents(as.kes, team, 'AUR')).toEqual([]);
    const small = await clientEvents(as.kes, team, 'KES', 5);
    expect(small.length).toBe((await clientEvents(as.kes, team, 'KES')).length);
  });

  test('a team member may read the copy to preview the portal; a stranger reads nothing', async () => {
    const member = await clientEvents(as.ana, team, 'KES');
    expect(member.map((e) => e.id)).toEqual((await clientEvents(as.kes, team, 'KES')).map((e) => e.id));
    expect(await clientEvents(as.out, team, 'KES')).toEqual([]);
  });

  test('a client user still cannot read the team’s documents', async () => {
    const { data } = await as.kes.from('docs').select('id').eq('team_id', team);
    expect(data ?? []).toEqual([]);
  });

  test('a shipment taken out of an import leaves the client’s page, without the reason (#1213)', async () => {
    const evs = book(7, 'KES', true);
    const id = evs[0].shipmentId!;
    const w1 = await as.ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-w1-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: evs } });
    expect(w1.error).toBeNull();
    expect(portalView(await clientEvents(as.kes, team, 'KES'), 'KES', now).rows.some((r) => r.id === id)).toBe(true);
    const out = { id: `wd-${id}`, aggregateId: id, shipmentId: id, type: 'SHIPMENT_WITHDRAWN', importId: `imp-${tag}`, reason: 'wrong spreadsheet, internal note', occurredAt: now, recordedAt: now, source: 'manual', ws: 'live' };
    const w2 = await as.ana.from('docs').insert({ team_id: team, collection: 'events', id: `batch-w2-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: [out] } });
    expect(w2.error).toBeNull();
    const after = await clientEvents(as.kes, team, 'KES');
    const copy = after.find((e) => e.type === 'SHIPMENT_WITHDRAWN');
    expect(copy?.shipmentId).toBe(id);
    expect(JSON.stringify(copy)).not.toMatch(/reason|importId|spreadsheet/);
    expect(portalView(after, 'KES', now).rows.some((r) => r.id === id)).toBe(false);
    // another client's copy does not get it
    expect((await clientEvents(as.ana, team, 'AUR')).some((e) => e.type === 'SHIPMENT_WITHDRAWN')).toBe(false);
  });
});
