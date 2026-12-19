// Issue #8 in the browser: the standalone build, built with SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY,
// against a running Supabase. Someone not signed in gets the sign-in screen; a contributor's writes reach
// a teammate live; a viewer cannot write. Needs the same three variables as supabase.test.ts and a build
// made with them (pnpm build); skipped without them.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { test, expect, type Page } from '@playwright/test';

const URL = process.env.SUPABASE_URL;
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const tag = Math.random().toString(36).slice(2, 8);

test.skip(!(URL && ANON && SERVICE), 'needs a running Supabase');

let admin: SupabaseClient;
const made: string[] = [];
let team = '';

async function user(name: string) {
  const email = `${name}-${tag}@example.test`;
  const password = `pw-${tag}-${name}-0123456789`;
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user!.id);
  const sb = createClient(URL!, ANON!, { auth: { persistSession: false } });
  const s = await sb.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { id: data.user!.id, sb, session: s.data.session! };
}

// supabase-js keeps the session in local storage under sb-<first part of the host>-auth-token
const storageKey = `sb-${new globalThis.URL(URL ?? 'http://x').hostname.split('.')[0]}-auth-token`;
async function signedIn(page: Page, session: unknown) {
  await page.addInitScript(([k, v]) => localStorage.setItem(k as string, v as string), [storageKey, JSON.stringify(session)]);
}

test.beforeAll(async () => {
  admin = createClient(URL!, SERVICE!, { auth: { persistSession: false } });
});
test.afterAll(async () => {
  if (team) await admin.from('teams').delete().eq('id', team);
  for (const id of made) await admin.auth.admin.deleteUser(id);
});

test('someone not signed in gets the sign-in screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await expect(page.locator('main')).toHaveCount(0);
});

test('a contributor\'s writes reach a viewer on the same team, live; the viewer cannot write', async ({ browser }) => {
  const ana = await user('ana');
  const vic = await user('vic');
  // only an admin of a team, or someone the owner lists in team_founders, starts a team
  await admin.from('team_founders').upsert({ user_id: (await ana.sb.auth.getSession()).data.session!.user.id });
  const t = await ana.sb.rpc('create_team', { team_name: `Team ${tag}` });
  if (t.error) throw t.error;
  team = t.data as string;
  const add = await ana.sb.from('memberships').insert({ team_id: team, user_id: vic.id, role: 'viewer' });
  if (add.error) throw add.error;

  const errors: string[] = [];
  const open = async (session: unknown) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.addInitScript('window.__GLOBE_STATIC = true;');
    await signedIn(page, session);
    await page.goto('/#tower');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    return page;
  };

  // the viewer is watching first
  const v = await open(vic.session);
  await expect(v.getByText('Ask the owner for Contributor access to load data.')).toBeVisible();
  await v.waitForTimeout(5000); // live subscriptions attach

  const a = await open(ana.session);
  await a.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(a.getByText(/Creating shipments/)).toBeHidden({ timeout: 90_000 });

  // the viewer's screen fills in without a reload
  await expect(v.getByText('Ask the owner for Contributor access to load data.')).toBeHidden({ timeout: 30_000 });
  await v.evaluate(() => (location.hash = 'shipments'));
  await expect.poll(() => v.locator('main tbody tr').count(), { timeout: 30_000 }).toBeGreaterThan(10);

  // and what reached the server was written by the contributor only
  const rows = await admin.from('docs').select('written_by').eq('team_id', team);
  expect(rows.data!.length).toBeGreaterThan(0);
  expect(new Set(rows.data!.map((r) => r.written_by))).toEqual(new Set([ana.id]));
  expect(errors).toEqual([]);
});
