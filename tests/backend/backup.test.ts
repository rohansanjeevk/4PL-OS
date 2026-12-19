// Backups on the free plan (supabase/migrations/…_backups.sql, issue #108), rehearsed against the local
// Supabase: a team's documents and members are changed, deleted and added to after a moment in time; a dry run
// reports the undo and changes nothing; the restore puts back exactly what was there, the projected shipments
// included; the restore can itself be undone; and no signed-in user can read the history or run a restore.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { flatten, project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!(URL && ANON && SERVICE))('backups and restore', () => {
  let admin: SupabaseClient;
  let member: SupabaseClient;
  let team = '';
  const users: string[] = [];
  const now = Date.now();

  const snapshot = async () => {
    // the team's own events about its people (#377) record every change to memberships, a restore's included, so they are left out here
    const { data: docs } = await admin.from('docs').select('collection, id, data').eq('team_id', team).not('id', 'like', 'live_evt_team_%').order('collection').order('id');
    const { data: members } = await admin.from('memberships').select('user_id, role, display_name').eq('team_id', team).order('user_id');
    const shipments = project(flatten((docs ?? []).filter((d) => d.collection === 'events') as { id: string; data: Record<string, unknown> }[]), now);
    return { docs, members, shipments: JSON.stringify([...shipments.values()]) };
  };
  const batch = (id: string, events: KernelEvent[]) => ({ team_id: team, collection: 'events', id, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
  const restore = (back_to: string, apply: boolean) => admin.rpc('backup_restore', { team, back_to, apply });

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    const t = await admin.from('teams').insert({ name: `Backup ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    const ids: string[] = [];
    for (const role of ['admin', 'viewer'] as const) {
      const email = `backup-${role}-${tag}@example.test`;
      const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
      const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (u.error) throw u.error;
      users.push(u.data.user.id);
      ids.push(u.data.user.id);
      await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role, display_name: role });
      if (role === 'admin') {
        member = createClient(URL!, ANON!, { auth: { persistSession: false } });
        const s = await member.auth.signInWithPassword({ email, password });
        if (s.error) throw s.error;
      }
    }
    const ev = (i: number) => creationEvent(`SBK${tag}${i}`, makePlan(i, 9, now - 3 * 864e5).plan, now - 3 * 864e5);
    const w = await admin.from('docs').insert([
      { ...batch(`b1-${tag}`, [ev(0), ev(1)]), written_by: ids[0] },
      { ...batch(`b2-${tag}`, [ev(2)]), written_by: ids[0] },
      { team_id: team, collection: 'staging', id: `stg-${tag}`, data: { status: 'pending', label: 'a file' }, written_by: ids[0] },
    ]);
    if (w.error) throw w.error;
  }, 60_000);

  afterAll(async () => {
    if (team) await admin.from('teams').delete().eq('id', team);
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('a restore puts back exactly what was there at a moment, and can itself be undone', async () => {
    const before = await snapshot();
    expect(before.docs).toHaveLength(3);
    await sleep(1100);
    const moment = new Date().toISOString();
    await sleep(1100);

    // the damage: a document deleted, one overwritten, one added, a member's role changed and another removed
    await admin.from('docs').delete().eq('team_id', team).eq('id', `b2-${tag}`);
    await admin.from('docs').update({ data: { status: 'posted', label: 'changed' } }).eq('team_id', team).eq('id', `stg-${tag}`);
    await admin.from('docs').insert({ ...batch(`bad-${tag}`, [creationEvent(`SBAD${tag}`, makePlan(7, 9, now).plan, now)]), written_by: users[0] });
    await admin.from('memberships').update({ role: 'admin' }).eq('team_id', team).eq('user_id', users[1]);
    await admin.from('memberships').delete().eq('team_id', team).eq('user_id', users[0]);
    const damaged = await snapshot();
    expect(damaged.shipments).not.toBe(before.shipments);

    // a dry run says what it would undo and changes nothing
    const dry = await restore(moment, false);
    expect(dry.error).toBeNull();
    expect(dry.data).toEqual(expect.arrayContaining([
      { tbl: 'docs', op: 'removed', rows: 3 }, // the added batch, and the two team events the role change and removal wrote (#377)
      { tbl: 'docs', op: 'put back', rows: 2 },
      { tbl: 'memberships', op: 'put back', rows: 2 },
    ]));
    expect(await snapshot()).toEqual(damaged);

    const afterDamage = new Date().toISOString();
    await sleep(1100);
    const done = await restore(moment, true);
    expect(done.error).toBeNull();
    expect(await snapshot()).toEqual(before);

    // the restore is recorded like any change, so it can be undone
    expect((await restore(afterDamage, true)).error).toBeNull();
    expect(await snapshot()).toEqual(damaged);
    expect((await restore(moment, true)).error).toBeNull();
    expect(await snapshot()).toEqual(before);
  }, 60_000);

  test('a restore cannot go back further than the history kept', async () => {
    const r = await restore(new Date(now - 400 * 864e5).toISOString(), false);
    expect(r.error?.message).toMatch(/History is kept from/);
  });

  test('no signed-in user can run a restore or read the history', async () => {
    expect((await member.rpc('backup_restore', { team, back_to: new Date().toISOString(), apply: false })).error).not.toBeNull();
    expect((await member.schema('backup').from('history').select('seq').limit(1)).data ?? []).toHaveLength(0);
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.rpc('backup_restore', { team, back_to: new Date().toISOString(), apply: false })).error).not.toBeNull();
  });
});
