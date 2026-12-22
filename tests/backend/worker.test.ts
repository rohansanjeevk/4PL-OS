// The scheduled worker (server/worker, issue #11) against the local Supabase, with no browser: a team's live
// workspace with a port strike in it gets radar warnings and one ops plan waiting for a person; practice data
// is never touched; a second run adds nothing; Claude is used only within the team's unattended budget, and
// the room falls back to its rules past it. Needs the same variables as supabase.test.ts; skipped without.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { LIVE_WORLD } from '../../src/kernel/world';
import { flatten } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';
import { handleWorker, releaseStale, restStore, unattendedAsk, type WorkerEnv } from '../../server/worker/edge';
import { runAll, type WorkerStore } from '../../server/worker/run';
import { carrierClients } from '../../server/carriers/carriers';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const D = 864e5,
  H = 36e5;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('scheduled worker against Supabase', () => {
  let admin: SupabaseClient;
  let stub: Server;
  const now = Date.now();
  const env: WorkerEnv = {};
  const teams: Record<string, string> = {};
  const made: string[] = [];
  let fixture: KernelEvent[] = [];
  let claudeCalls = 0;
  let stubDelayMs = 0;

  // one team only, so other test files' teams are left alone
  const only = (team: string): WorkerStore => ({ ...restStore(env), teams: async () => [team] });
  const eventsOf = async (team: string) => {
    const { data, error } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', 'events');
    if (error) throw error;
    return flatten(data as { id: string; data: Record<string, unknown> }[]);
  };
  const seed = async (name: string, live: boolean) => {
    const t = await admin.from('teams').insert({ name: `Worker ${name} ${tag}` }).select('id').single();
    if (t.error) throw t.error;
    teams[name] = t.data.id;
    const evs = live ? fixture.map((e) => ({ ...e, ws: 'live' as const })) : fixture;
    const rows = [];
    for (let i = 0; i < evs.length; i += 800) rows.push({ team_id: t.data.id, collection: 'events', id: `batch-${i}`, data: { kind: 'batch', source: 'sim', label: 'fixture', events: evs.slice(i, i + 800) } });
    // one batch a statement, as the app writes them: together they ran close to the database's 8 s limit (#879)
    for (const row of rows) {
      const w = await admin.from('docs').insert(row);
      if (w.error) throw w.error;
    }
    return t.data.id as string;
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    // a port strike at Nhava Sheva, seen through the shipments that call there (the simulated network
    // stands in for a team's own tracked shipments)
    LIVE_WORLD.overlays = [{ id: 'wk1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
    resetPanel();
    const panel = await buildPanel(now);
    fixture = panel.ships
      .filter((s) => s.plannedEta > now - 50 * D && s.legs.some((l) => l.milestones.some((m) => m.locationId === 'INNSA')))
      .flatMap((s) => s.events)
      .filter((e) => e.recordedAt <= now)
      .sort((a, b) => a.recordedAt - b.recordedAt);
    LIVE_WORLD.overlays = [];
    resetPanel();

    // a stub of the Claude API that answers every room prompt with a small JSON reply
    stub = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', async () => {
        claudeCalls++;
        if (stubDelayMs) await new Promise((r) => setTimeout(r, stubDelayMs));
        const body = JSON.parse(raw);
        res.setHeader('content-type', 'text/event-stream');
        const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        send('message_start', { type: 'message_start', message: { id: 'msg_stub', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 1 } } });
        send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
        send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"assessment":"Protect the premium clients first.","priorities":["premium SLAs"],"say":"Agreed.","picks":[],"approve":[],"cut":[],"summary":"Hold and inform clients.","watch":["berth queue"],"notices":[]}' } });
        send('content_block_stop', { type: 'content_block_stop', index: 0 });
        send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 300 } });
        send('message_stop', { type: 'message_stop' });
        res.end();
      });
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE, WORKER_SECRET: `secret-${tag}` } satisfies WorkerEnv);

    await seed('live', true);
    await seed('practice', false);
    await seed('claude', true);
    await seed('broke', true);
    await seed('slow', true);
  }, 120_000);

  afterAll(async () => {
    stub?.close();
    if (!admin) return;
    const ids = Object.values(teams);
    if (ids.length) {
      await admin.from('worker_runs').delete().in('team_id', ids);
      await admin.from('teams').delete().in('id', ids);
    }
    for (const id of made) await admin.auth.admin.deleteUser(id);
  });

  test('the fixture is big enough to raise an incident', () => {
    expect(fixture.length).toBeGreaterThan(3000);
  });

  test('with no browser and no Claude: warnings raised and one plan drafted, waiting for a person', async () => {
    const [row] = await runAll(only(teams.live), () => null, { now });
    expect(row).toMatchObject({ team_id: teams.live, status: 'ok', plans: 1, ai: 'rules' });
    expect(row.live_shipments).toBeGreaterThan(300);
    expect(row.incidents).toBeGreaterThan(0);
    expect(row.raised).toBeGreaterThan(0);
    expect(row.ms).toBeLessThan(60_000);

    const evs = await eventsOf(teams.live);
    const raised = evs.filter((e) => e.type === 'RADAR_RAISED');
    const plans = evs.filter((e) => e.type === 'OPS_PLAN');
    expect(raised.length).toBe(row.raised);
    expect(raised.every((e) => e.ws === 'live' && e.actor === 'system')).toBe(true);
    expect(plans).toHaveLength(1);
    const plan = (plans[0] as Extract<KernelEvent, { type: 'OPS_PLAN' }>).plan;
    expect(plans[0].ws).toBe('live');
    expect(plan.mode).toBe('rules');
    expect(plan.incidentId).toMatch(/^inc:/);
    // nothing approved, nothing ordered (CLAUDE.md rule 4)
    expect(evs.some((e) => e.type === 'OPS_PLAN_DECIDED' || e.type === 'MITIGATION')).toBe(false);
  }, 120_000);

  test('later runs pick up what one run left (40 warnings, 12 triage notes and one plan at most), then add nothing', async () => {
    const counts: { raised: number; plans: number; triaged: number }[] = [];
    // the same moment each time: as time moves on, the radar may rightly find more
    const at = now + 60_000;
    for (let i = 1; i <= 20; i++) {
      const [row] = await runAll(only(teams.live), () => null, { now: at });
      expect(row.status).toBe('ok');
      expect(row.raised).toBeLessThanOrEqual(40);
      expect(row.plans).toBeLessThanOrEqual(1);
      expect(row.triaged ?? 0).toBeLessThanOrEqual(12);
      counts.push({ raised: row.raised, plans: row.plans, triaged: row.triaged ?? 0 });
      if (!row.raised && !row.plans && !row.triaged) break;
    }
    expect(counts.at(-1)).toEqual({ raised: 0, plans: 0, triaged: 0 });
    const before = (await eventsOf(teams.live)).length;
    const [row] = await runAll(only(teams.live), () => null, { now: at });
    expect(row).toMatchObject({ status: 'ok', raised: 0, plans: 0, triaged: 0 });
    expect((await eventsOf(teams.live)).length).toBe(before);
    // one plan per incident, each still waiting for a person
    const plans = (await eventsOf(teams.live)).filter((e) => e.type === 'OPS_PLAN') as Extract<KernelEvent, { type: 'OPS_PLAN' }>[];
    expect(new Set(plans.map((p) => p.plan.incidentId)).size).toBe(plans.length);
  }, 120_000);

  test('practice data is never read as live and nothing is written to it', async () => {
    const [row] = await runAll(only(teams.practice), () => null, { now });
    expect(row).toMatchObject({ status: 'ok', live_shipments: 0, raised: 0, plans: 0 });
    expect((await eventsOf(teams.practice)).length).toBe(fixture.length);
  }, 60_000);

  test('Claude takes part within the team budget, and every call is logged against the team', async () => {
    const ask = unattendedAsk({ ...env, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, WORKER_DAILY_BUDGET_USD: '5' }, teams.claude);
    const [row] = await runAll(only(teams.claude), () => ask, { now });
    expect(row).toMatchObject({ status: 'ok', plans: 1, ai: 'claude' });
    expect(claudeCalls).toBeGreaterThan(0);
    const { data } = await admin.from('ai_calls').select('user_id, unattended, status, cost_micro_usd').eq('team_id', teams.claude);
    expect(data!.length).toBe(claudeCalls);
    expect(data!.every((c) => c.user_id === null && c.unattended && c.status === 'ok' && c.cost_micro_usd > 0)).toBe(true);
  }, 120_000);

  test('past the budget the room works by its rules and Claude is not called', async () => {
    const before = claudeCalls;
    const ask = unattendedAsk({ ...env, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, WORKER_DAILY_BUDGET_USD: '0.01' }, teams.broke);
    const [row] = await runAll(only(teams.broke), () => ask, { now });
    expect(row).toMatchObject({ status: 'ok', plans: 1, ai: 'rules' });
    expect(claudeCalls).toBe(before);
    // calls refused by the budget never reached Claude, so they leave no row to be counted as failures (#266)
    const { data } = await admin.from('ai_calls').select('status').eq('team_id', teams.broke);
    expect(data!.filter((c) => c.status !== 'ok')).toEqual([]);
  }, 120_000);

  test('a slow Claude cannot run the room past its deadline: the plan is still saved, nothing left reserved', async () => {
    stubDelayMs = 2_000;
    try {
      const ask = unattendedAsk({ ...env, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, WORKER_DAILY_BUDGET_USD: '5' }, teams.slow);
      const [row] = await runAll(only(teams.slow), () => ask, { now, budgetMs: 3_000 });
      expect(row).toMatchObject({ status: 'ok', plans: 1 });
      expect(row.ms).toBeLessThan(4_000); // without the deadline, six calls of 2 s each
      const plans = (await eventsOf(teams.slow)).filter((e) => e.type === 'OPS_PLAN');
      expect(plans).toHaveLength(1);
      const { data } = await admin.from('ai_calls').select('status').eq('team_id', teams.slow);
      expect(data!.length).toBeGreaterThan(0);
      expect(data!.length).toBeLessThan(6); // calls past the deadline were never made
      expect(data!.some((c) => c.status === 'reserved')).toBe(false);
    } finally {
      stubDelayMs = 0;
    }
  }, 60_000);

  test('a call left reserved by a run that was cut off is released after ten minutes', async () => {
    const old = new Date(Date.now() - 11 * 60_000).toISOString();
    const ins = await admin.from('ai_calls').insert({ team_id: teams.slow, user_id: null, unattended: true, at: old, kind: 'json', tier: 'default', model: 'm', prompt_chars: 1, status: 'reserved', cost_micro_usd: 999_999 }).select('id').single();
    if (ins.error) throw ins.error;
    await releaseStale(env);
    const { data } = await admin.from('ai_calls').select('status, cost_micro_usd').eq('id', ins.data.id).single();
    expect(data).toMatchObject({ status: 'error', cost_micro_usd: 0 });
  });

  test('carrier tracking: a real load event from the carrier becomes a live milestone, once', async () => {
    // one live shipment with an ocean leg run by Maersk, nothing reported yet
    let found: { id: string; plan: any; createdAt: number } | undefined;
    for (let i = 0; i < 300 && !found; i++) {
      const p = makePlan(i, 31, now);
      const l = p.plan.legs.find((x) => x.mode === 'ocean');
      if (l && l.milestones.some((m) => m.code === 'LOADED')) found = p;
    }
    const legPlan = found!.plan.legs.find((x: any) => x.mode === 'ocean');
    legPlan.partyId = 'MAEU';
    legPlan.details = { ...legPlan.details, container: 'MSKU7654321' };
    found!.plan.refs = { ...found!.plan.refs, Container: 'MSKU7654321' };
    const created = { ...creationEvent(found!.id, found!.plan, now - 864e5), ws: 'live' } as KernelEvent;
    const t = await admin.from('teams').insert({ name: `Worker tracking ${tag}` }).select('id').single();
    teams.tracking = t.data!.id;
    await admin.from('docs').insert({ team_id: teams.tracking, collection: 'events', id: created.id, data: { kind: 'event', event: created } });
    const ship = project([created], now).get(found!.id)!;
    const loaded = ship.legs.find((l) => l.seq === legPlan.seq)!.milestones.find((m) => m.code === 'LOADED')!;
    const at = Math.min(now - 3600_000, loaded.plannedAt);

    // a stub of the carrier's DCSA events endpoint
    const asked: string[] = [];
    const carrier = createServer((req, res) => {
      asked.push(`${req.headers['consumer-key']} ${req.url}`);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify([
        { eventType: 'EQUIPMENT', eventClassifierCode: 'ACT', equipmentEventTypeCode: 'LOAD', eventDateTime: new Date(at).toISOString(), emptyIndicatorCode: 'LADEN', equipmentReference: 'MSKU7654321', eventLocation: { UNLocationCode: loaded.locationId } },
        { eventType: 'EQUIPMENT', eventClassifierCode: 'ACT', equipmentEventTypeCode: 'LOAD', eventDateTime: new Date(at).toISOString(), emptyIndicatorCode: 'LADEN', equipmentReference: 'MSKU7654321', eventLocation: { UNLocationCode: 'SGSIN' } },
      ]));
    });
    await new Promise<void>((r) => carrier.listen(0, '127.0.0.1', r));
    try {
      const carriers = carrierClients({ CARRIER_MAEU_KEY: 'test-key', CARRIER_MAEU_URL: `http://127.0.0.1:${(carrier.address() as AddressInfo).port}/events` });
      const [row] = await runAll(only(teams.tracking), () => null, { now, carriers, trackSlots: 1 });
      expect(row).toMatchObject({ status: 'ok', tracked: 1, carrier_calls: 1, carrier_errors: 0 });
      expect(asked[0]).toMatch(/^test-key \/events\?equipmentReference=MSKU7654321/);
      const ms = (await eventsOf(teams.tracking)).filter((e) => e.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }>[];
      expect(ms).toHaveLength(1);
      expect(ms[0]).toMatchObject({ code: 'LOADED', classifier: 'ACT', at, locationId: loaded.locationId, ws: 'live', actor: 'carrier:MAEU' });
      const { data } = await admin.from('worker_runs').select('tracked, carrier_calls').eq('team_id', teams.tracking);
      expect(data).toEqual([{ tracked: 1, carrier_calls: 1 }]);
      const [again] = await runAll(only(teams.tracking), () => null, { now: now + 60_000, carriers, trackSlots: 1 });
      expect(again.tracked ?? 0).toBe(0);
      expect((await eventsOf(teams.tracking)).filter((e) => e.type === 'MILESTONE')).toHaveLength(1);
    } finally {
      carrier.close();
    }
  }, 60_000);

  test('runs are recorded; an admin reads their own team’s, an outsider none', async () => {
    await runAll(only(teams.live), () => null, { now: now + 120_000 });
    const email = `worker-admin-${tag}@example.test`;
    const password = `pw-${tag}-0123456789`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    made.push(u.data.user!.id);
    await admin.from('memberships').insert({ team_id: teams.live, user_id: u.data.user!.id, role: 'admin' });
    const sb = createClient(URL!, ANON!, { auth: { persistSession: false } });
    await sb.auth.signInWithPassword({ email, password });
    const { data } = await sb.from('worker_runs').select('team_id, status');
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((r) => r.team_id === teams.live && r.status === 'ok')).toBe(true);
    const anon = createClient(URL!, ANON!, { auth: { persistSession: false } });
    expect((await anon.from('worker_runs').select('id')).data ?? []).toHaveLength(0);
  }, 60_000);

  test('over HTTP: a run needs the secret; health needs nothing and gives nothing away', async () => {
    const post = (secret?: string) => handleWorker(new Request('http://x/worker', { method: 'POST', headers: secret ? { 'x-worker-secret': secret } : {} }), env);
    expect((await post()).status).toBe(401);
    expect((await post('wrong')).status).toBe(401);
    const h = await handleWorker(new Request('http://x/worker'), env);
    const body = await h.json();
    expect(h.status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['failuresIn24h', 'lastRunAt', 'minutesSinceLastRun', 'ok', 'runsIn24h']);
    expect(await (await handleWorker(new Request('http://x/worker'), {})).json()).toMatchObject({ ok: false, reason: 'not configured' });
  });
});
