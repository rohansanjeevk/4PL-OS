// The standalone site without an account (#1625): the practice copy opens from the sign-in card or from /?try, asks the server
// for nothing, and keeps apart from a team's work in the same browser. Needs only a build made with SUPABASE_URL and
// SUPABASE_PUBLISHABLE_KEY, not a running Supabase: every request that would leave the page is stopped and counted.
import { test, expect, type Page } from '@playwright/test';

const ROUTES = ['tower', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'clients', 'processes', 'analytics', 'evolution'];
async function watch(page: Page) {
  const seen = { server: [] as string[], errors: [] as string[], files: [] as string[] };
  page.on('pageerror', (e) => seen.errors.push(String(e).slice(0, 200)));
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'localhost') {
      seen.files.push(u.pathname);
      if (u.pathname.startsWith('/api/')) seen.server.push(u.href);
      return route.continue();
    }
    if (!/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) seen.server.push(u.href);
    return route.abort();
  });
  return seen;
}
const badge = (page: Page) => page.locator('header').getByText('Practice copy', { exact: true });
const SESSION = JSON.stringify({ access_token: 'a.b.c', refresh_token: 'r', expires_at: 4102444800, token_type: 'bearer', user: { id: 'u1', email: 'ana@example.test' } });

test('the link opens the whole app on practice data and asks the server for nothing', async ({ page }) => {
  test.setTimeout(300_000);
  const seen = await watch(page);
  await page.goto('/?try');
  await page.getByRole('button', { name: /^Generate 100 simulated shipments/ }).click();
  await expect(badge(page)).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Creating shipments', { timeout: 60_000 });
  // the bar at its fullest still holds, and so does the menu at its end
  await expect(page.getByRole('button', { name: 'Branches' })).toBeVisible();
  for (const w of [1440, 1280, 390]) {
    await page.setViewportSize({ width: w, height: 1000 });
    const look = page.locator('header').getByRole('button', { name: 'Look', exact: true });
    await look.click();
    await page.waitForTimeout(300);
    const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('header *')].map((e) => e.getBoundingClientRect().right)));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bar-${w}.png` });
    expect(right, `the bar at ${w}`).toBeLessThanOrEqual(w);
    const menu = (await page.getByRole('menu', { name: 'Look' }).boundingBox())!;
    expect(menu.x, `the Look menu at ${w}`).toBeGreaterThanOrEqual(w > 640 ? 76 : 0);
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const r of ROUTES) {
    await page.evaluate((h) => (location.hash = h), r);
    await expect(page.locator(`main[data-route="${r}"]`)).toBeVisible();
    if (r === 'data') await expect(page.locator('main')).toContainText('Links for carriers, drivers and suppliers');
    await page.waitForTimeout(700);
  }
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'intake'));
  await expect(page.getByTestId('kept-here')).toBeVisible();
  for (const r of ['orders', 'analytics', 'audit']) {
    await page.evaluate((h) => (location.hash = h), r);
    await page.waitForTimeout(700);
  }
  expect(seen.server).toEqual([]);
  expect(seen.errors).toEqual([]);
  expect(seen.files.filter((f) => /SignIn-|supabase/i.test(f) && !/SignInGate/.test(f))).toEqual([]);
  await page.waitForTimeout(1500);
  await page.reload();
  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await page.evaluate(() => (location.hash = 'data'));
  await expect(page.locator('main')).toContainText(/1\d\d shipments/, { timeout: 60_000 }); // still there
});

test('the welcome’s four doors work here too', async ({ page }) => {
  test.setTimeout(300_000);
  const seen = await watch(page);
  const note = page.getByTestId('door-note');
  await page.goto('/?try');
  await page.getByRole('button', { name: /Check freight invoices/ }).first().click();
  await expect(note).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('prospect-headline')).toBeInViewport();
  await note.getByRole('button', { name: /^Next: see a late shipment/ }).click();
  await expect(page.getByText(/equally likely arrivals, an estimate/)).toBeVisible({ timeout: 90_000 });
  await note.getByRole('button', { name: /^Next: watch agents/ }).click();
  await expect(page.getByText('Awaiting your decision').first()).toBeVisible({ timeout: 90_000 });
  await note.getByRole('button', { name: /^Next: look around/ }).click();
  await expect(page.locator('main[data-route="tower"]')).toContainText('Arrivals, next two weeks', { timeout: 60_000 });
  expect(seen.server).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test('the sign-in card leads there, and the bar leads back', async ({ page }) => {
  await watch(page);
  await page.goto('/');
  const go = page.getByRole('button', { name: 'Try it without an account' });
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const scheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await expect(go).toBeVisible();
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/card-${w}-${scheme}.png` });
    }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go.click();
  await expect(badge(page)).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/practice-1440.png` });
  await page.locator('header').getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
});

test('somebody signed in is never moved to the practice copy by the link', async ({ page }) => {
  await watch(page);
  await page.goto('/');
  await page.evaluate((s) => localStorage.setItem(`sb-${new URL((window as any).__BACKEND.supabaseUrl).hostname.split('.')[0]}-auth-token`, s), SESSION);
  await page.goto('/?try');
  await expect(page.getByText(/Checking your sign-in|could not be reached|Email me a sign-in link/).first()).toBeVisible();
  await expect(page.locator('main')).toHaveCount(0);
  await expect(badge(page)).toHaveCount(0);
});

test('the practice copy and a team’s work in the same browser never meet', async ({ page }) => {
  await watch(page);
  await page.goto('/');
  const TEAM = { 'fourpl.ws': 'live', 'fourpl.team': 'team-1', 'fourpl-role-preview': 'viewer', 'fourpl-os-local-v1': '{"events/x":{"kind":"event"}}' };
  await page.evaluate((t) => Object.entries(t).forEach(([k, v]) => localStorage.setItem(k, v)), TEAM);
  await page.goto('/?try');
  await expect(page.getByRole('button', { name: 'Sandbox', exact: true })).toHaveAttribute('aria-pressed', 'true'); // not the team's Live
  await page.getByRole('button', { name: /^Generate 100 simulated shipments/ }).click();
  await expect(page.locator('main')).not.toContainText('Creating shipments', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  const kept = await page.evaluate((t) => Object.fromEntries(Object.keys(t).map((k) => [k, localStorage.getItem(k)])), TEAM);
  expect(kept).toEqual(TEAM);
});
