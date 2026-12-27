// Alerts with approve and reject links (server/notify, issue #104) against the local Supabase: when the worker
// drafts a plan, the team's contributors and admins get an email with their own link (viewers get nothing);
// opening the link changes nothing; approving records the person and orders the moves in the live workspace;
// a link works once, expires, and stops working for someone who can no longer decide; a plan already decided
// cannot be decided again; rejecting orders nothing. Needs the same variables as supabase.test.ts.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { LIVE_WORLD } from '../../src/kernel/world';
import { flatten } from '../../src/kernel/projector';
import { projectPlans } from '../../src/kernel/ops';
import type { KernelEvent } from '../../src/kernel/types';
import { restStore, type WorkerEnv } from '../../server/worker/edge';
import { runAll, type WorkerStore } from '../../server/worker/run';
import { handleAct, restNotifyStore } from '../../server/notify/edge';
import { notifyPlan, type Sender } from '../../server/notify/notify';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const D = 864e5,
  H = 36e5;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('alerts with approve and reject links', () => {
  let admin: SupabaseClient;
  // a fixed instant: the simulated history behind the fixture moves with the clock, and at some times only one
  // incident has shipments the carrier has not advised; at this one two do, every time
  const now = Date.UTC(2026, 11, 16, 9);
  const clock = () => now + 60_000; // the link page's clock, a minute after the run
  const env: WorkerEnv = {};
  let team = '';
  const people: Record<'contributor' | 'admin' | 'viewer', { id: string; email: string }> = {} as never;
  const sent: { to: string; subject: string; text: string }[] = [];
  const sender: Sender = { name: 'test', send: async (m) => void sent.push(m) };
  const only = (): WorkerStore => ({ ...restStore(env), teams: async () => [team] });
  const notify = () => ({ store: restNotifyStore(env), appUrl: 'https://app.test/', sender });
  const eventsOf = async () => {
    const { data, error } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events');
    if (error) throw error;
    return flatten(data as { id: string; data: Record<string, unknown> }[]);
  };
  const post = (body: unknown, method = 'POST') => handleAct(new Request('http://fn.test/act', { method, body: method === 'POST' ? JSON.stringify(body) : undefined }), env, clock());
  const tokenFor = (email: string, planRef: string) => {
    const m = sent.filter((x) => x.to === email && x.text.includes(`ops plan ${planRef} `)).at(-1);
    return /act\.html#t=([A-Za-z0-9_-]+)/.exec(m?.text ?? '')?.[1] ?? '';
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    LIVE_WORLD.overlays = [{ id: 'nt1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
    resetPanel();
    const panel = await buildPanel(now);
    const fixture = panel.ships
      .filter((s) => s.plannedEta > now - 50 * D && s.legs.some((l) => l.milestones.some((m) => m.locationId === 'INNSA')))
      .flatMap((s) => s.events)
      .filter((e) => e.recordedAt <= now)
      .map((e) => ({ ...e, ws: 'live' as const }))
      .sort((a, b) => a.recordedAt - b.recordedAt);
    LIVE_WORLD.overlays = [];
    resetPanel();
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE } satisfies WorkerEnv);

    const t = await admin.from('teams').insert({ name: `Alerts ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    team = t.data.id;
    const rows = [];
    for (let i = 0; i < fixture.length; i += 800) rows.push({ team_id: team, collection: 'events', id: `batch-${i}`, data: { kind: 'batch', source: 'sim', label: 'fixture', events: fixture.slice(i, i + 800) } });
    // one batch a statement, as the app writes them: together they ran close to the database's 8 s limit (#879)
    for (const row of rows) {
      const w = await admin.from('docs').insert(row);
      if (w.error) throw w.error;
    }
    for (const role of ['contributor', 'admin', 'viewer'] as const) {
      const email = `${role}-${tag}@example.test`;
      const u = await admin.auth.admin.createUser({ email, email_confirm: true });
      if (u.error) throw u.error;
      people[role] = { id: u.data.user.id, email };
      const m = await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role });
      if (m.error) throw m.error;
    }
  }, 120_000);

  afterAll(async () => {
    if (!admin) return;
    if (team) {
      await admin.from('worker_runs').delete().eq('team_id', team);
      await admin.from('teams').delete().eq('id', team);
    }
    for (const p of Object.values(people)) await admin.auth.admin.deleteUser(p.id);
  });

  let first = { id: '', ref: '' };
  test('a drafted plan reaches the contributor and the admin by email, each with their own link; the viewer gets nothing', async () => {
    const [row] = await runAll(only(), () => null, { now, notify: notify() });
    // notified counts both alert kinds (#104): the plan alert and the radar-warning digest, each to the
    // contributor and the admin; the viewer gets neither
    expect(row).toMatchObject({ status: 'ok', plans: 1, notified: 4 });
    const plan = projectPlans(await eventsOf())[0];
    first = { id: plan.id, ref: plan.ref };
    const planMail = sent.filter((m) => m.subject.startsWith('Ops plan waiting:'));
    const radarMail = sent.filter((m) => m.subject.startsWith('Radar warning'));
    expect(planMail.map((m) => m.to).sort()).toEqual([people.admin.email, people.contributor.email].sort());
    expect(radarMail.map((m) => m.to).sort()).toEqual([people.admin.email, people.contributor.email].sort());
    expect(sent).toHaveLength(4);
    expect(planMail[0].subject).toBe(`Ops plan waiting: ${plan.incidentTitle}`);
    // a warning approves nothing, so the digest carries no action link
    expect(radarMail.every((m) => !m.text.includes('#t='))).toBe(true);
    const [a, b] = [tokenFor(people.contributor.email, plan.ref), tokenFor(people.admin.email, plan.ref)];
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    // what is stored can not be used: the body has no link, and links are kept only as hashes
    const { data: notes } = await admin.from('notifications').select('status, body, user_id, kind').eq('team_id', team);
    expect(notes!.map((n) => n.kind).sort()).toEqual(['plan', 'plan', 'radar', 'radar']);
    expect(notes!.map((n) => n.status)).toEqual(['sent', 'sent', 'sent', 'sent']);
    expect(notes!.some((n) => n.body.includes(a) || n.body.includes('#t='))).toBe(false);
    const { data: links } = await admin.from('action_links').select('token_hash').eq('team_id', team);
    expect(links).toHaveLength(2);
    expect(links!.some((l) => l.token_hash === a)).toBe(false);
  }, 120_000);

  test('opening the link changes nothing: a GET is refused, and viewing writes no event', async () => {
    const before = (await eventsOf()).length;
    expect((await post(null, 'GET')).status).toBe(405);
    const v = await post({ t: tokenFor(people.contributor.email, first.ref), op: 'view' });
    expect(v.status).toBe(200);
    expect(await v.json()).toMatchObject({ ok: true, state: 'open', plan: { ref: first.ref } });
    expect((await eventsOf()).length).toBe(before);
    expect((await post({ t: 'not-a-real-token-but-long-enough-to-look-like-one', op: 'view' })).status).toBe(404);
  });

  test('approving records the person and orders the moves in the live workspace; the link works once', async () => {
    const r = await post({ t: tokenFor(people.contributor.email, first.ref), op: 'approve' });
    const body = await r.json();
    expect(r.status).toBe(200);
    expect(body).toMatchObject({ ok: true, state: 'done', decision: 'approve' });
    const evs = await eventsOf();
    const decided = evs.filter((e) => e.type === 'OPS_PLAN_DECIDED') as Extract<KernelEvent, { type: 'OPS_PLAN_DECIDED' }>[];
    expect(decided).toHaveLength(1);
    expect(decided[0]).toMatchObject({ planId: first.id, actor: people.contributor.id, auto: false, ws: 'live' });
    const plan = projectPlans(evs).find((p) => p.id === first.id)!;
    expect(decided[0].approved.sort()).toEqual(plan.actions.map((a) => a.id).sort());
    const moves = evs.filter((e) => e.type === 'MITIGATION' && e.planId === first.id);
    expect(moves).toHaveLength(body.moves);
    expect(moves.every((e) => e.ws === 'live' && e.actor === people.contributor.id)).toBe(true);
    // the plan's warnings are taken over, as when approving in the app
    expect(plan.exceptions.length).toBeGreaterThan(0);
    const taken = evs.filter((e) => e.type === 'EXC_COMMENT' && e.text.includes(`ops plan ${first.ref}`));
    expect(taken.length).toBe(plan.exceptions.length);
    const again = await post({ t: tokenFor(people.contributor.email, first.ref), op: 'approve' });
    expect(again.status).toBe(409);
    expect((await again.json()).reason).toMatch(/already used/);
  });

  test('a plan already decided cannot be decided from another link', async () => {
    const r = await post({ t: tokenFor(people.admin.email, first.ref), op: 'reject' });
    expect(r.status).toBe(409);
    expect((await r.json()).reason).toMatch(/already approved/);
  });

  test('rejecting orders nothing and takes nothing over; the ops room shows it as rejected', async () => {
    // the next run drafts the plan for the second incident and raises the next batch of fresh warnings
    // (a run raises at most MAX_RAISED), so again two plan alerts plus two radar digests
    const [row] = await runAll(only(), () => null, { now, notify: notify() });
    expect(row).toMatchObject({ status: 'ok', plans: 1, notified: 4 });
    const second = projectPlans(await eventsOf()).find((p) => p.id !== first.id)!;
    const before = (await eventsOf()).length;
    const r = await post({ t: tokenFor(people.contributor.email, second.ref), op: 'reject' });
    expect(r.status).toBe(200);
    const evs = await eventsOf();
    expect(evs.length).toBe(before + 1);
    expect(evs.filter((e) => e.type === 'MITIGATION' && e.planId === second.id)).toHaveLength(0);
    const p = projectPlans(evs).find((x) => x.id === second.id)!;
    expect(p.decided).toMatchObject({ by: people.contributor.id, approved: [], rejected: true });
  }, 120_000);

  test('once one link for a plan is used, no other link for it can be claimed', async () => {
    const second = projectPlans(await eventsOf()).find((p) => p.id !== first.id)!;
    const { error } = await admin.from('action_links').update({ used_at: new Date().toISOString(), decision: 'approve' }).eq('team_id', team).eq('user_id', people.admin.id).eq('plan_id', second.id);
    expect(error?.code).toBe('23505');
  });

  test('an expired link is refused, and so is a person who can no longer decide plans', async () => {
    const second = projectPlans(await eventsOf()).find((p) => p.id !== first.id)!;
    await admin.from('action_links').update({ expires_at: new Date(clock() - 1000).toISOString() }).eq('team_id', team).eq('user_id', people.admin.id).eq('plan_id', second.id);
    const r = await post({ t: tokenFor(people.admin.email, second.ref), op: 'view' });
    expect(r.status).toBe(410);
    // a third plan for the same incident is not drafted for three days, so use the admin's first link after
    // demoting them: the role is checked before the plan
    await admin.from('memberships').update({ role: 'viewer' }).eq('team_id', team).eq('user_id', people.admin.id);
    const d = await post({ t: tokenFor(people.admin.email, first.ref), op: 'view' });
    expect(d.status).toBe(403);
    await admin.from('memberships').update({ role: 'admin' }).eq('team_id', team).eq('user_id', people.admin.id);
  });

  test('without an email provider, notifications are recorded as held and no link is made', async () => {
    const plan = projectPlans(await eventsOf())[0];
    const n = await notifyPlan(restNotifyStore(env), team, { ...plan, id: `${plan.id}-held` }, { now, appUrl: 'https://app.test', sender: null });
    expect(n).toBe(2);
    const { data } = await admin.from('notifications').select('status').eq('team_id', team).eq('ref', `${plan.id}-held`);
    expect(data!.map((x) => x.status)).toEqual(['held', 'held']);
    const { data: links } = await admin.from('action_links').select('token_hash').eq('team_id', team).eq('plan_id', `${plan.id}-held`);
    expect(links).toHaveLength(0);
    // a repeat for the same plan adds nothing
    expect(await notifyPlan(restNotifyStore(env), team, { ...plan, id: `${plan.id}-held` }, { now, appUrl: 'https://app.test', sender: null })).toBe(0);
  });

  test('without a sign-in, no notification or link can be read', async () => {
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const { data } = await anon.from('notifications').select('id').eq('team_id', team);
    expect(data ?? []).toHaveLength(0);
    const { data: links } = await anon.from('action_links').select('token_hash').eq('team_id', team);
    expect(links ?? []).toHaveLength(0);
  });
});
