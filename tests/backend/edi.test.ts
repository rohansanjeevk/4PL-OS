// The EDI file drop (server/edi, issue #105) against the local Supabase: files dropped in a team's inbox folder
// of the Storage bucket "edi" are read by the scheduled worker, logged, and moved; a status that matches the plan
// becomes a live milestone, the rest goes to the intake queue; an invoice becomes INVOICE_RECEIVED; a bad file
// is rejected with a reason; the same file dropped again is read once; contributors drop only in their own team.
// A load a person books gets an IFTMIN booking request in the team's outbox, written once (#105 part 2).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { flatten, project } from '../../src/kernel/projector';
import { LOC } from '../../src/kernel/ref';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';
import { restEdiStore, restStore, type WorkerEnv } from '../../server/worker/edge';
import { runAll, type WorkerStore } from '../../server/worker/run';
import { readEdifact } from '../../server/edi/envelope';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

describe.skipIf(!(URL && ANON && SERVICE))('EDI file drop', () => {
  let admin: SupabaseClient;
  const now = Date.now();
  const env: WorkerEnv = {};
  const teams: string[] = [];
  const users: string[] = [];
  let team = '';
  let other = '';
  let iftsta = '';
  let loaded = { at: 0, place: '' };
  const only = (): WorkerStore => ({ ...restStore(env), teams: async () => [team] });
  const run = (at = now) => runAll(only(), () => null, { now: at, edi: restEdiStore(env) });
  const drop = async (name: string, text: string) => {
    const { error } = await admin.storage.from('edi').upload(`${team}/inbox/${name}`, new Blob([text], { type: 'text/plain' }));
    if (error) throw error;
  };
  const listed = async (folder: string) => ((await admin.storage.from('edi').list(`${team}/${folder}`)).data ?? []).map((x) => x.name).filter((x) => !x.startsWith('.'));
  const docsOf = async (collection: string) => {
    const { data, error } = await admin.from('docs').select('id, data').eq('team_id', team).eq('collection', collection);
    if (error) throw error;
    return data as { id: string; data: Record<string, unknown> }[];
  };

  beforeAll(async () => {
    admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
    Object.assign(env, { SUPABASE_URL: URL, SUPABASE_PUBLISHABLE_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE } satisfies WorkerEnv);
    for (const name of ['EDI', 'EDI other']) {
      const t = await admin.from('teams').insert({ name: `${name} ${tag}` }).select('id').single();
      if (t.error) throw t.error;
      teams.push(t.data.id);
    }
    [team, other] = teams;
    // one live shipment with an ocean leg run by Hapag-Lloyd
    let created: KernelEvent | undefined;
    for (let i = 0; i < 400 && !created; i++) {
      const p = makePlan(i, 91, now - 5 * 864e5);
      const leg = p.plan.legs.find((l) => l.mode === 'ocean' && l.milestones.some((m) => m.code === 'LOADED'));
      if (!leg) continue;
      const plan: ShipmentPlan = JSON.parse(JSON.stringify(p.plan));
      const l = plan.legs.find((x) => x.seq === leg.seq)!;
      l.partyId = 'HLCU';
      l.details = { ...l.details, container: 'HLXU2222222' };
      created = { ...creationEvent(p.id, plan, p.createdAt), ws: 'live' } as KernelEvent;
      const m = project([created!], now).get(p.id)!.legs.find((x) => x.seq === leg.seq)!.milestones.find((x) => x.code === 'LOADED')!;
      loaded = { at: Math.min(now - 3600_000, m.plannedAt), place: m.locationId };
    }
    await admin.from('docs').insert({ team_id: team, collection: 'events', id: created!.id, data: { kind: 'event', event: created } });
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: LOC[loaded.place].tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(loaded.at).map((x) => [x.type, x.value]));
    const when = `${p.year}${p.month}${p.day}${p.hour}${p.minute}`;
    const body = ['UNH+1+IFTSTA:D:99B:UN', 'BGM+23+1+9', 'CNI+1', 'STS+1+48', 'RFF+BN:5555', `DTM+334:${when}:203`, `LOC+175+${loaded.place}:::PORT`, 'TDT+20+1W+1++HLCU:172:166', 'EQD+CN+HLXU2222222+45G1:102:5+++5', 'CNI+2', 'STS+1+48', `DTM+334:${when}:203`, `LOC+175+${loaded.place}:::PORT`, 'TDT+20+1W+1++HLCU:172:166', 'EQD+CN+ZZZU0000001+45G1:102:5+++5'];
    iftsta = ["UNA:+.? '", 'UNB+UNOA:1+HAPAG-LLOYD+4PLOS+261216:0600+77', ...body, `UNT+${body.length + 1}+1`, 'UNZ+1+77'].join("'") + "'";
  }, 60_000);

  afterAll(async () => {
    if (!admin) return;
    for (const t of teams) {
      for (const folder of ['inbox', 'processed', 'rejected', 'outbox']) {
        const names = ((await admin.storage.from('edi').list(`${t}/${folder}`)).data ?? []).map((x) => `${t}/${folder}/${x.name}`);
        if (names.length) await admin.storage.from('edi').remove(names);
      }
      await admin.from('worker_runs').delete().eq('team_id', t);
      await admin.from('teams').delete().eq('id', t);
    }
    for (const u of users) await admin.auth.admin.deleteUser(u);
  });

  test('files in the inbox are read, logged and moved; matches become live events, the rest is queued', async () => {
    await drop('hl-status.edi', iftsta);
    await drop('dlv.csv', 'Carrier,Invoice,Date,Currency,Reference,Description,Amount\nHLCU,HL-9,2026-12-14,USD,HLXU2222222,Ocean freight,1500\n');
    await drop('broken.edi', iftsta.replace(`UNT+16+1`, 'UNT+9+1'));
    const [row] = await run();
    expect(row).toMatchObject({ status: 'ok', edi_files: 3 });
    const { data: log } = await admin.from('edi_files').select('name, status, format, reason, milestones, staged, invoices, path').eq('team_id', team).order('name');
    expect(log!.map((l) => [l.name, l.status, l.format])).toEqual([
      ['broken.edi', 'rejected', 'EDIFACT'],
      ['dlv.csv', 'ok', 'CSV invoice'],
      ['hl-status.edi', 'ok', 'IFTSTA'],
    ]);
    expect(log![0].reason).toMatch(/UNT says message 1 has 9 segments; it has 16/);
    expect(log![2]).toMatchObject({ milestones: 1, staged: 1 });
    expect(await listed('inbox')).toEqual([]);
    expect((await listed('processed')).length).toBe(2);
    expect((await listed('rejected')).length).toBe(1);
    const events = flatten(await docsOf('events'));
    const ms = events.filter((e) => e.type === 'MILESTONE') as Extract<KernelEvent, { type: 'MILESTONE' }>[];
    expect(ms).toHaveLength(1);
    expect(ms[0]).toMatchObject({ code: 'LOADED', locationId: loaded.place, ws: 'live', source: 'edi', actor: 'edi:HLCU' });
    expect(events.filter((e) => e.type === 'INVOICE_RECEIVED')).toHaveLength(1);
    const staging = await docsOf('staging');
    expect(staging).toHaveLength(1);
    expect(staging[0].data).toMatchObject({ ws: 'live', status: 'pending', source: 'edi' });
  }, 60_000);

  test('the same file dropped again is read once: no new log row, no new events', async () => {
    const before = flatten(await docsOf('events')).length;
    await drop('hl-status-again.edi', iftsta);
    const [row] = await run(now + 60_000);
    expect(row.edi_files ?? 0).toBe(0);
    const { count } = await admin.from('edi_files').select('id', { count: 'exact', head: true }).eq('team_id', team);
    expect(count).toBe(3);
    expect(flatten(await docsOf('events')).length).toBe(before);
    expect((await docsOf('staging')).length).toBe(1);
    expect((await listed('processed')).some((n) => n.includes('duplicate-hl-status-again.edi'))).toBe(true);
  }, 60_000);

  test("a contributor drops files in their own team's inbox only, and reads the team's log", async () => {
    const email = `edi-${tag}@example.test`;
    const password = `pw-${tag}-${Math.random().toString(36).slice(2)}`;
    const u = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (u.error) throw u.error;
    users.push(u.data.user.id);
    await admin.from('memberships').insert({ team_id: team, user_id: u.data.user.id, role: 'contributor' });
    const me = createClient(URL!, ANON!, { auth: { persistSession: false } });
    const s = await me.auth.signInWithPassword({ email, password });
    if (s.error) throw s.error;
    const mine = await me.storage.from('edi').upload(`${team}/inbox/mine.csv`, new Blob(['x']));
    expect(mine.error).toBeNull();
    const theirs = await me.storage.from('edi').upload(`${other}/inbox/theirs.csv`, new Blob(['x']));
    expect(theirs.error).not.toBeNull();
    const outside = await me.storage.from('edi').upload(`${team}/processed/sneaky.csv`, new Blob(['x']));
    expect(outside.error).not.toBeNull();
    const outbox = await me.storage.from('edi').upload(`${team}/outbox/forged.iftmin.edi`, new Blob(['x']));
    expect(outbox.error).not.toBeNull();
    const { data: log } = await me.from('edi_files').select('name').eq('team_id', team);
    expect(log!.length).toBe(3);
  }, 60_000);

  test('a load a person books gets one booking message per ocean leg in the outbox, written once', async () => {
    // a second live shipment that starts in three days, booked by a person
    let created: KernelEvent | undefined;
    for (let i = 0; i < 400 && !created; i++) {
      const p = makePlan(i, 92, now, 0, now + 3 * 864e5);
      if (!p.plan.legs.some((l) => l.mode === 'ocean')) continue;
      const plan: ShipmentPlan = JSON.parse(JSON.stringify(p.plan));
      plan.ref = `4PL-OUT-${tag}`;
      for (const l of plan.legs) {
        if (l.mode === 'ocean') l.partyId = 'MAEU';
        l.details = l.details.equipment ? { equipment: l.details.equipment } : {};
      }
      created = { ...creationEvent(p.id, plan, now - 60_000), ws: 'live' } as KernelEvent;
    }
    const sid = created!.shipmentId;
    const booking = { id: `evt_manual_book_${tag}`, aggregateId: `L-${tag}`, shipmentId: `L-${tag}`, type: 'LOAD_BOOKED', loadId: `L-${tag}`, bookedShipmentId: sid, occurredAt: now - 30_000, recordedAt: now - 30_000, source: 'manual', actor: users[0] ?? 'user', ws: 'live' } as KernelEvent;
    for (const e of [created!, booking]) await admin.from('docs').insert({ team_id: team, collection: 'events', id: e.id, data: { kind: 'event', event: e } });
    const edi = restEdiStore(env);
    const book = () => runAll(only(), () => null, { now, edi, outbox: { store: edi, sender: '4PLOS' } });
    const oceanLegs = (created as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan.legs.filter((l) => l.mode === 'ocean').length;
    const [row] = await book();
    expect(row.status).toBe('ok');
    expect(row.booking_messages).toBe(oceanLegs);
    const files = await listed('outbox');
    expect(files.filter((n) => n.startsWith(`4PL-OUT-${tag}-${sid}-leg`)).length).toBe(oceanLegs);
    const { data: blob } = await admin.storage.from('edi').download(`${team}/outbox/${files.find((n) => n.startsWith(`4PL-OUT-${tag}`))}`);
    const ic = readEdifact(await blob!.text());
    expect(ic.receiver).toBe('MAEU');
    expect(ic.messages[0].type).toBe('IFTMIN');
    const written = (await docsOf('events')).map((d) => (d.data as { event: KernelEvent }).event).filter((e) => e.type === 'BOOKING_MESSAGE_WRITTEN');
    expect(written.length).toBe(oceanLegs);
    expect(written.every((e) => e.ws === 'live')).toBe(true);
    const { data: runs } = await admin.from('worker_runs').select('booking_messages').eq('team_id', team).order('id', { ascending: false }).limit(1);
    expect(runs![0].booking_messages).toBe(oceanLegs);
    // the next run writes nothing again
    const [again] = await book();
    expect(again.booking_messages).toBe(0);
  }, 60_000);
});
