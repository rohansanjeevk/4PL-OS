// server/read/live.ts against the local Supabase: a team's documents are read with the caller's own
// sign-in (row-level security decides), paged past the row limit, and only live events come out.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { loadTeamDocs, withLiveTeam } from '../../server/read/live';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('reading a live workspace on the server', () => {
  let admin: SupabaseClient;
  const made: string[] = [];
  let team = '';
  const tokens: Record<string, string> = {};
  const now = Date.now();
  const plans = [1, 2, 3, 4, 5].map((i) => makePlan(i, 99, now));

  const user = async (name: string) => {
    const email = `read-${name}-${tag}@example.test`;
    const password = `pw-${tag}-${name}-0123456789`;
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    made.push(data.user!.id);
    const sb = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await sb.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    tokens[name] = s.data.session!.access_token;
    return sb;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const ana = await user('ana');
    await user('out');
    // only an admin of a team, or someone the owner lists in team_founders, starts a team
    await admin.from('team_founders').upsert({ user_id: (await ana.auth.getSession()).data.session!.user.id });
    const t = await ana.rpc('create_team', { team_name: `Read ${tag}` });
    if (t.error) throw t.error;
    team = t.data as string;
    // four live shipments, one in the sandbox, one document each
    const rows = plans.map((p, i) => {
      const e = creationEvent(p.id, p.plan, p.createdAt);
      return { team_id: team, collection: 'events', id: `ev_${tag}_${i}`, data: { kind: 'event', event: i < 4 ? ({ ...e, ws: 'live' } as KernelEvent) : e } };
    });
    const ins = await ana.from('docs').insert(rows);
    if (ins.error) throw ins.error;
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const id of made) await admin.auth.admin.deleteUser(id);
  });

  test('a member reads every live document, page by page, and not the sandbox', async () => {
    const docs = await loadTeamDocs({ url: URL!, publishableKey: ANON! }, tokens.ana, team, 2);
    // four live shipment documents, plus the event of ana joining the team she made (#377); the sandbox shipment is
    // not downloaded (liveOnly)
    expect(docs.length).toBe(5);
    expect(docs.some((d) => d.id === `ev_${tag}_4`)).toBe(false);
    expect(docs.filter((d) => d.id.startsWith('live_evt_team_')).length).toBe(1);
    const ids = withLiveTeam(docs, now, (t) => [...t.shipments.keys()].sort());
    expect(ids).toEqual(plans.slice(0, 4).map((p) => p.id).sort());
  });

  test('someone not on the team reads nothing', async () => {
    expect(await loadTeamDocs({ url: URL!, publishableKey: ANON! }, tokens.out, team)).toEqual([]);
  });

  test('a bad token is an error, not an empty answer', async () => {
    await expect(loadTeamDocs({ url: URL!, publishableKey: ANON! }, 'not-a-token', team)).rejects.toThrow(/docs 401/);
  });
});
