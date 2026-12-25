// The client portal (#12) in the browser: the standalone build against a running Supabase. A client user
// who signs in gets their own client's page in place of the app, with their live shipments only and the
// updates the team approved; a team member still gets the app. Needs the same variables as signin.spec.ts
// and a build made with them (pnpm build); skipped without them.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

test.skip(!(URL && ANON && SERVICE), 'needs a running Supabase');

let admin: SupabaseClient;
const made: string[] = [];
let team = '';
const now = Date.now();
const refs = { KES: [] as string[], AUR: [] as string[], sandbox: [] as string[] };

async function user(name: string) {
  const email = `pp-${name}-${tag}@example.test`;
  const password = `pw-${tag}-${name}-0123456789`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user!.id);
  const sb = createClient(URL!, ANON!, { auth: { persistSession: false } });
  const s = await sb.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { id: data.user!.id, sb, session: s.data.session!, email };
}

const storageKey = `sb-${new globalThis.URL(URL ?? 'http://x').hostname.split('.')[0]}-auth-token`;
async function signedIn(page: Page, session: unknown) {
  await page.addInitScript(([k, v]) => localStorage.setItem(k as string, v as string), [storageKey, JSON.stringify(session)]);
}

const book = (i: number, clientId: 'KES' | 'AUR', live: boolean) => {
  const p = makePlan(i, 8383, now, 30);
  const ref = `PP${clientId}${i}${tag}`.toUpperCase();
  const id = `PP-${clientId}-${i}-${tag}${live ? '' : '-sbx'}`;
  const out: KernelEvent[] = [creationEvent(id, { ...p.plan, clientId, ref }, p.createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  (live ? refs[clientId] : refs.sandbox).push(ref);
  return out.map((e) => ({ ...e, id: `${e.id}-${tag}`, ...(live ? { ws: 'live' } : {}) }) as KernelEvent);
};

test.beforeAll(async () => {
  admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
});
test.afterAll(async () => {
  if (team) await admin.from('teams').delete().eq('id', team);
  for (const id of made) await admin.auth.admin.deleteUser(id);
});

test('a client user gets their own client’s page; a team member gets the app', async ({ browser }) => {
  const ana = await user('ana');
  const kes = await user('kes');
  // only an admin of a team, or someone the owner lists in team_founders, starts a team
  await admin.from('team_founders').upsert({ user_id: (await ana.sb.auth.getSession()).data.session!.user.id });
  const t = await ana.sb.rpc('create_team', { team_name: `Portal ${tag}` });
  if (t.error) throw t.error;
  team = t.data as string;
  const add = await admin.from('client_members').insert({ team_id: team, user_id: kes.id, client_id: 'KES' });
  if (add.error) throw add.error;
  const at = now - 3600_000;
  const notice = { id: `notice-${tag}`, aggregateId: '_client:KES', shipmentId: '_client', occurredAt: at, recordedAt: at, source: 'manual', actor: ana.id, ws: 'live', type: 'CLIENT_NOTICE_APPROVED', clientId: 'KES', kind: 'weekly', subject: `Your week ${tag}`, body: 'Three shipments moved this week.', by: 'rules' };
  const events = [...[1, 2, 3, 4].flatMap((i) => book(i, 'KES', true)), ...[5, 6].flatMap((i) => book(i, 'AUR', true)), ...book(7, 'KES', false), notice];
  const w = await ana.sb.from('docs').insert({ team_id: team, collection: 'events', id: `batch-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events } });
  if (w.error) throw w.error;

  const errors: string[] = [];
  const open = async (session: unknown) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript('window.__GLOBE_STATIC = true;');
    await signedIn(page, session);
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    return page;
  };

  // the client user
  const c = await open(kes.session);
  await expect(c.getByRole('heading', { name: 'Kestrel Home Appliances: your shipments' })).toBeVisible();
  await c.getByRole('button', { name: 'All', exact: true }).click();
  const table = c.getByRole('table', { name: 'Your shipments' });
  await expect(table.locator('tbody tr')).toHaveCount(refs.KES.length);
  const text = (await table.textContent()) ?? '';
  for (const r of refs.KES) expect(text).toContain(r);
  for (const r of [...refs.AUR, ...refs.sandbox]) expect(text).not.toContain(r);
  await expect(c.getByText(/On time, last 90 days/)).toBeVisible();
  await expect(c.getByText(/Emissions, last 90 days \(estimate\)/)).toBeVisible();
  // no part of the app, and no money
  await expect(c.getByRole('navigation')).toHaveCount(0);
  await expect(c.getByText(/margin|revenue|₹/i)).toHaveCount(0);
  await c.getByRole('tab', { name: /Updates from your team \(1\)/ }).click();
  await expect(c.getByText(`Your week ${tag}`)).toBeVisible();
  // the download is the client feed's shipments table
  const [dl] = await Promise.all([c.waitForEvent('download'), c.getByRole('button', { name: 'Download shipments (CSV)' }).click()]);
  const body = readFileSync(await dl.path(), 'utf8');
  expect(body.startsWith('shipment_id,ref,client_id')).toBe(true);
  for (const r of refs.AUR) expect(body).not.toContain(r);

  // #516: once the team stores its goods, the client has a warehouse page, and a notice it sends reaches the warehouse
  await expect(c.getByRole('tab', { name: 'Warehouse' })).toHaveCount(0);
  const wms = (type: string, x: object) => ({ id: `${type}-${tag}`, aggregateId: '_wms', shipmentId: '_wms', occurredAt: at, recordedAt: at, source: 'manual', actor: ana.id, ws: 'live', type, ...x });
  const stored = await ana.sb.from('docs').insert({ team_id: team, collection: 'events', id: `wms-${tag}`, data: { kind: 'batch', source: 'manual', label: 'fixture', events: [
    wms('WMS_CUSTOMER_SET', { customerId: 'KES', name: 'Kestrel', site: 'BHW', storagePalletDayInr: 20, inboundPalletInr: 100 }),
    wms('WMS_ASN_SET', { asnId: `n-${tag}`, customerId: 'KES', ref: `IN-${tag}`, expectedAt: at, lines: [{ sku: 'KETTLE', pallets: 2, units: 40 }] }),
    wms('WMS_RECEIVED', { asnId: `n-${tag}`, at, lines: [{ sku: 'KETTLE', pallets: 1, units: 20 }] }),
    wms('WMS_PUTAWAY', { asnId: `n-${tag}`, sku: 'KETTLE', location: 'A01-01-1', at }),
  ] } });
  if (stored.error) throw stored.error;
  await c.getByRole('button', { name: 'Refresh' }).click();
  await c.getByRole('tab', { name: 'Warehouse' }).click();
  const store = c.getByTestId('portal-warehouse');
  await expect(store.getByRole('table', { name: 'Your stock' })).toContainText('KETTLE');
  await expect(store.getByRole('table', { name: 'Your notices' })).toContainText('2 pallets expected, 1 received');
  await store.getByLabel('Your reference').fill(`IN2-${tag}`);
  await store.getByLabel('Arrives on').fill(new Date(now + 5 * 864e5).toISOString().slice(0, 10));
  await store.getByLabel('Coming item 1').fill('TOASTER');
  await store.getByLabel('Coming pallets 1').fill('3');
  await store.getByLabel('Coming units 1').fill('60');
  await store.getByRole('button', { name: 'Send the notice' }).click();
  await expect(store.getByRole('table', { name: 'Your notices' })).toContainText('TOASTER, 3 pallets');
  await store.getByLabel('Your order reference').fill(`OUT-${tag}`);
  await store.getByLabel('Leave by').fill(new Date(now + 6 * 864e5).toISOString().slice(0, 10));
  await store.getByLabel('Sending item 1').fill('KETTLE');
  await store.getByLabel('Sending units 1').fill('20');
  await store.getByRole('button', { name: 'Send the request' }).click();
  await expect(store.getByRole('table', { name: 'Your requests' })).toContainText('Waiting for the warehouse');

  // the team member still gets the app
  const a = await open(ana.session);
  await expect(a.getByRole('heading', { name: /your shipments/ })).toHaveCount(0);
  await expect(a.getByRole('navigation', { name: 'Apps' })).toBeVisible();
  expect(errors).toEqual([]);
});
