// A branch of the live workspace (#1380): it runs as live (no practice data, no simulator), it can be moved on, and
// nothing done in it reaches live: back in live not one event has been added, and no live document is simulated.
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

/** The live workspace's event documents in this browser's store: their count, and how many carry a simulated event. */
const liveDocs = (page: Page) =>
  page.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: { source?: string }; events?: { source?: string }[] }>;
    const live = Object.entries(all).filter(([k]) => k.startsWith('events/live_'));
    const sim = live.filter(([, d]) => [d.event, ...(d.events ?? [])].some((e) => e?.source === 'sim')).length;
    return { n: live.length, sim };
  });

test('a branch of live: work in it, move it on, and live gains nothing, simulated or not', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.getByPlaceholder('Registered name').fill('Acme Foods Pvt Ltd');
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(main).toContainText('Acme');
  await expect.poll(async () => (await liveDocs(page)).n, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  const before = await liveDocs(page);
  expect(before.sim).toBe(0);

  await page.getByRole('button', { name: 'Branches' }).click();
  const panel = page.getByRole('dialog', { name: 'Branches' });
  await expect(panel).toContainText('New branch of the live workspace');
  await panel.getByLabel('Branch name').fill('Second client');
  await panel.getByRole('button', { name: 'Make the branch and open it' }).click();
  const bar = page.getByRole('status', { name: 'Working in a branch' });
  await expect(bar).toContainText('a private copy of the live workspace', { timeout: 30_000 });
  await expect(main).toContainText('Acme');
  // it runs as live: no simulator to load practice shipments
  await expect(page.getByRole('button', { name: /Generate 100 simulated shipments/ })).toHaveCount(0);

  // work in it, then move it on ten days
  await page.getByPlaceholder('Registered name').fill('Beta Traders LLP');
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(main).toContainText('Beta');
  await bar.getByRole('button', { name: 'Move on 10 days' }).click();
  await expect(bar).toContainText('Moved on 10 days', { timeout: 30_000 });
  await expect(bar).toContainText('real shipments copied from live do not move by themselves');
  await page.waitForTimeout(1000);
  expect(await liveDocs(page), 'nothing written in the branch reached live').toEqual(before);

  // back in live: Acme, no Beta, and not one event more
  await bar.getByRole('button', { name: 'Back to Live' }).click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(() => (location.hash = 'tower'));
  await expect(main).toContainText('Acme', { timeout: 30_000 });
  await expect(main).not.toContainText('Beta Traders');
  await page.waitForTimeout(1000);
  expect(await liveDocs(page), 'live gained no event and no simulated document from the branch').toEqual(before);
  expect(app.errors).toEqual([]);
});
