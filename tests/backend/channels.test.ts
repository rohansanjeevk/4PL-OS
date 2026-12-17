// Alerts to the team's Slack or Teams channel (…_team_channels.sql, server/notify, issue #104) against the
// local Supabase: only admins set a channel and only to a real webhook address; nobody signed in can read the
// address; members see how the last post went; the worker's store reads the channels and logs each post once.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { restChannelStore } from '../../server/notify/edge';
import { postPlan } from '../../server/notify/channels';
import type { Plan } from '../../src/kernel/ops';
import type { Env } from '../../server/ai/handler';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const SLACK = `https://hooks.slack.com/services/T${tag}/B${tag}/secret${tag}`;
const plan = { id: `plan-${tag}`, ref: 'OP-1', incidentTitle: 'Port strike', mode: 'rules', actions: [], forecast: { ships: 3, lateBase: 2, latePlan: 1 } } as unknown as Plan;

describe.skipIf(!(URL && ANON && SERVICE))('Slack and Teams channels', () => {
  let admin: SupabaseClient;
  const as: Record<'admin' | 'viewer', SupabaseClient> = {} as never;
  let team = '';
  const users: string[] = [];
  const env: Env = {};

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE });
    const t = await admin.from('teams').insert({ name: `Channels ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    for (const role of ['admin', 'viewer'] as const) {
      const email = `ch-${role}-${tag}@example.test`;
      const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
      const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (u.error) throw u.error;
      users.push(u.data.user.id);
      await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
      as[role] = createClient(URL!, ANON!, { auth: { persistSession: false } });
      const s = await as[role].auth.signInWithPassword({ email, password });
      if (s.error) throw s.error;
    }
  }, 60_000);

  afterAll(async () => {
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('only admins set a channel, and only to a webhook address', async () => {
    expect((await as.viewer.rpc('set_team_channel', { team, kind: 'slack', url: SLACK })).error).not.toBeNull();
    expect((await as.admin.rpc('set_team_channel', { team, kind: 'slack', url: 'https://example.com/hook' })).error?.message).toMatch(/not a Slack webhook/);
    expect((await as.admin.rpc('set_team_channel', { team, kind: 'email', url: SLACK })).error).not.toBeNull();
    expect((await as.admin.rpc('set_team_channel', { team, kind: 'slack', url: SLACK })).error).toBeNull();
  });

  test('nobody signed in can read the address; members see the status', async () => {
    for (const c of [as.admin, as.viewer]) expect((await c.from('team_channels').select('url')).data ?? []).toHaveLength(0);
    const st = await as.viewer.rpc('team_channel_status', { team });
    expect(st.error).toBeNull();
    expect(st.data).toHaveLength(1);
    expect(st.data[0].kind).toBe('slack');
    expect(JSON.stringify(st.data)).not.toContain('secret');
  });

  test('the worker posts a plan once per channel and logs it', async () => {
    const store = restChannelStore(env);
    expect(await store.channels(team)).toEqual([{ kind: 'slack', url: SLACK }]);
    const sent: string[] = [];
    const post = async (url: string) => (sent.push(url), 200);
    expect(await postPlan(store, post, team, plan, 'https://app.test')).toBe(1);
    expect(await postPlan(store, post, team, plan, 'https://app.test')).toBe(0);
    expect(sent).toEqual([SLACK]);
    const { data: rows } = await admin.from('notifications').select('user_id, channel, status, body').eq('team_id', team);
    expect(rows).toHaveLength(1);
    expect(rows![0]).toMatchObject({ user_id: null, channel: 'slack', status: 'sent' });
    const st = await as.admin.rpc('team_channel_status', { team });
    expect(st.data[0].last_status).toBe('sent');
    // a person's own notifications stay theirs: a channel post is not visible as anyone's
    expect((await as.admin.from('notifications').select('id').eq('team_id', team)).data ?? []).toHaveLength(0);
  });

  test('an admin removes a channel', async () => {
    expect((await as.admin.rpc('set_team_channel', { team, kind: 'slack', url: null })).error).toBeNull();
    expect(await restChannelStore(env).channels(team)).toEqual([]);
  });
});
