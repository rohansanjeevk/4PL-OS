// A visitor to the artifact who may not write to the team's store (#1623): their own copy, everything in it usable, and the
// screens say where it is kept. The platform is stood in for; the rules are in tests/logic/visitorcopytest.ts.
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

/** can: what the platform says about writing; dbMs: how long the store takes; writes: whether it takes a write. */
async function platform(page: Page, o: { can: boolean | null; dbMs?: number; writes?: boolean }) {
  await page.addInitScript((o) => {
    const w = window as any;
    w.__teamReads = 0;
    const db = {
      collection: () => ({ onSnapshot: (cb: any) => { w.__teamReads++; setTimeout(() => cb({ docs: [], metadata: { fromCache: false } }), 5); return () => {}; } }),
      doc: () => ({ set: async () => { if (!o.writes) throw { code: 'invalid_argument' }; }, delete: async () => { if (!o.writes) throw { code: 'not-found' }; } }),
    };
    const user = { can: async () => o.can, canEdit: async () => false, isOwner: async () => false, id: async () => 'u_1' };
    w.claude = { use: async (n: string) => (n === 'user' ? user : n === 'db' ? (await new Promise((r) => setTimeout(r, o.dbMs ?? 5)), db) : null) };
  }, o);
}
const reads = (page: Page) => page.evaluate(() => (window as any).__teamReads);

for (const can of [false, null])
  test(`a stranger (told ${can}) can load practice data and keep it`, async ({ app }) => {
    const { page } = app;
    await platform(page, { can });
    await app.open();
    await page.getByRole('button', { name: /^Generate 100 simulated shipments/ }).click();
    await app.open('data');
    await expect(page.locator('main')).toContainText('100 shipments', { timeout: 60_000 });
    await expect(page.locator('main')).toContainText('Kept in this browser only, the Live workspace included.');
    await expect(page.locator('main')).toContainText('clearing this browser’s data clears it');
    expect(await reads(page)).toBe(0);
    await expect(page.locator('header').getByText('Practice copy', { exact: true })).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/data-1440.png` });
    for (const w of [1024, 1280, 1366, 1440]) {
      await page.setViewportSize({ width: w, height: 1000 });
      await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
      const menu = (await page.getByRole('menu', { name: 'Look' }).boundingBox())!;
      expect(menu.x >= 76 && menu.x + menu.width <= w, `the Look menu is on screen at ${w}: from ${menu.x}`).toBe(true);
      await page.keyboard.press('Escape');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForTimeout(1500);
    await page.reload();
    await expect(page.locator('main')).toContainText('100 shipments', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Live', exact: true }).click();
    await app.open('intake');
    await expect(page.getByTestId('kept-here')).toBeVisible();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/intake-1440.png` });
    expect(app.errors).toEqual([]);
  });

test('a contributor opens the team’s store as before', async ({ app }) => {
  await platform(app.page, { can: true, writes: true });
  await app.open('data');
  await expect(app.page.locator('main')).toContainText('Kept in the shared artifact database');
  expect(await reads(app.page)).toBeGreaterThan(0);
  expect(app.errors).toEqual([]);
});

test('on a slow line a new visitor can start at once, and a team member is told their work is not lost', async ({ app }) => {
  const { page } = app;
  await platform(page, { can: null, dbMs: 600_000 });
  await app.open();
  await expect(page.getByText('Opening 4PL OS…')).toBeVisible();
  const card = page.getByRole('status').filter({ hasText: 'You can start now' });
  await expect(card).toBeVisible({ timeout: 6000 });
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const scheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait-${w}-${scheme}.png` });
    }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await card.getByRole('button', { name: 'Open a practice copy' }).click();
  await expect(page.getByRole('button', { name: /^Generate 100 simulated/ })).toBeVisible();

  await page.evaluate(() => localStorage.setItem('fourpl.sharedOpened', '1'));
  await page.reload();
  await expect(page.getByText('Connecting to the shared store…')).toBeVisible();
  await expect(page.getByText('Your work is not lost')).toBeVisible({ timeout: 6000 });
  await page.waitForTimeout(15_000); // past the wait after which a new visitor's copy opens
  await expect(page.getByText('Your work is not lost')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/wait-team.png` });
  expect(app.errors).toEqual([]);
});

test('a full browser is said on screen', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open('data');
  const add = (n: string) => page.getByRole('group', { name: 'Scale test' }).getByRole('button', { name: n }).click();
  for (const n of ['+1,000', '+1,000']) {
    await add(n);
    await page.waitForTimeout(6000);
    console.log('T', n, await page.evaluate(() => `${((localStorage.getItem('fourpl-os-local-v1') ?? '').length / 1e6).toFixed(2)} M characters kept`), 'banner:', await page.getByText('This browser’s storage is full').count());
  }
  await expect(page.getByText('This browser’s storage is full')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/full.png` });
});
