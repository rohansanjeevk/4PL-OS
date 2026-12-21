// Alert settings from the screen (#160) against the local Supabase: the Supabase provider's `alerts` seam lets an
// admin add, replace and remove the team's Slack channel, refuses a contributor and a wrong address, shows every
// member how the last post went without the address, and keeps each person's own settings and alerts to them.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { supabaseBackend } from '../../src/kernel/providers/supabase';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const SLACK = `https://hooks.slack.com/services/T${tag}/B${tag}/one${tag}`;
const SLACK2 = `https://hooks.slack.com/services/T${tag}/B${tag}/two${tag}`;
type Role = 'admin' | 'contributor' | 'viewer';

describe.skipIf(!(URL && ANON && SERVICE))('alert settings through the seam', () => {
  let admin: SupabaseClient;
  const sb = {} as Record<Role, SupabaseClient>;
  const uid = {} as Record<Role, string>;
  let team = '';
  const users: string[] = [];
  const alerts = (r: Role) => supabaseBackend(sb[r], { teamId: team, teamName: `Alerts ${tag}`, role: r }).alerts!;

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Alerts ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    for (const role of ['admin', 'contributor', 'viewer'] as const) {
      const email = `alerts-${role}-${tag}@example.test`;
      const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
      const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (u.error) throw u.error;
      users.push(u.data.user.id);
      uid[role] = u.data.user.id;
      await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
      sb[role] = createClient(URL!, ANON!, { auth: { persistSession: false } });
      const s = await sb[role].auth.signInWithPassword({ email, password });
      if (s.error) throw s.error;
    }
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('an admin adds and replaces the Slack channel; a contributor and a wrong address are refused', async () => {
    expect(await alerts('admin').channels()).toEqual([]);
    await expect(alerts('contributor').setChannel('slack', SLACK)).rejects.toThrow(/Only admins/);
    await expect(alerts('admin').setChannel('slack', 'https://example.com/hook')).rejects.toThrow(/not a Slack webhook/);
    await alerts('admin').setChannel('slack', `  ${SLACK} `);
    const c = await alerts('contributor').channels();
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: 'slack', last: null });
    expect(Number.isFinite(c[0].addedAt)).toBe(true);
    expect(JSON.stringify(c)).not.toContain('hooks.slack.com');
    await alerts('admin').setChannel('slack', SLACK2);
    const { data } = await admin.from('team_channels').select('url').eq('team_id', team);
    expect(data).toEqual([{ url: SLACK2 }]);
  });

  test('every member sees how the last post went', async () => {
    const at = new Date(Date.now() - 60_000).toISOString();
    const w = await admin.from('notifications').insert({ team_id: team, user_id: null, kind: 'plan', ref: `plan-${tag}`, channel: 'slack', subject: 'Ops plan waiting', body: 'x', status: 'sent', sent_at: at });
    if (w.error) throw w.error;
    const [c] = await alerts('contributor').channels();
    expect(c.last).toMatchObject({ status: 'sent', at: Date.parse(at) });
  });

  test('an admin removes the channel', async () => {
    await alerts('admin').setChannel('slack', null);
    expect(await alerts('admin').channels()).toEqual([]);
  });

  test('my own settings and alerts are mine', async () => {
    expect(await alerts('contributor').myPrefs()).toBeNull();
    await alerts('contributor').savePrefs({ plans: false, radar: false, quietFrom: 22, quietTo: 7, tz: 'Europe/London' });
    expect(await alerts('contributor').myPrefs()).toEqual({ plans: false, radar: false, quietFrom: 22, quietTo: 7, tz: 'Europe/London' });
    await alerts('contributor').savePrefs({ plans: true, radar: true, quietFrom: null, quietTo: null, tz: 'Asia/Kolkata' });
    expect(await alerts('contributor').myPrefs()).toEqual({ plans: true, radar: true, quietFrom: null, quietTo: null, tz: 'Asia/Kolkata' });
    // another person's settings are not visible
    expect(await alerts('admin').myPrefs()).toBeNull();
    const w = await admin.from('notifications').insert({ team_id: team, user_id: uid.contributor, kind: 'plan', ref: `plan2-${tag}`, channel: 'email', subject: 'Ops plan waiting: port strike', body: 'x', status: 'held' });
    if (w.error) throw w.error;
    const mine = await alerts('contributor').myAlerts(5);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ subject: 'Ops plan waiting: port strike', status: 'held' });
    expect(await alerts('admin').myAlerts(5)).toEqual([]);
  });

  test('the alerts inbox (#378): each contributor and admin reads their own plan alerts with the plan id; a viewer reads none', async () => {
    const ref = `plan3-${tag}`;
    for (const r of ['contributor', 'admin'] as const) {
      const w = await admin.from('notifications').insert({ team_id: team, user_id: uid[r], kind: 'plan', ref, channel: 'email', subject: 'Ops plan waiting: canal closure', body: 'x', status: 'held' });
      if (w.error) throw w.error;
    }
    for (const r of ['contributor', 'admin'] as const) {
      const got = (await alerts(r).myAlerts(10)).filter((a) => a.ref === ref);
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ kind: 'plan', ref, subject: 'Ops plan waiting: canal closure' });
      expect(typeof got[0].id).toBe('string');
    }
    expect(await alerts('viewer').myAlerts(10)).toEqual([]);
    const { data } = await sb.viewer.from('notifications').select('id').eq('team_id', team);
    expect(data ?? []).toHaveLength(0);
  });
});
