// Branches (#1380): a private copy of the operation. Made from the top bar, it shows its colour and name on every
// screen; work done in it (a load planned, the simulator moved on ten days) stays in it, and back in the workspace not
// one event has been added.
import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';

/** Event documents in this browser's copy of the workspace (the local backend's store). */
const originalEvents = (page: Page) =>
  page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}')).filter((k) => k.startsWith('events/')).length);

test('a branch: work in it, move it on ten days, and the workspace has not gained one event', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 30_000 });
  // the workspace's own simulator stays still, so any new event could only have come from the branch
  await page.evaluate(() => localStorage.setItem('fourpl.autoSim', '0'));
  await page.reload();
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => originalEvents(page), { timeout: 10_000 }).toBeGreaterThan(100);
  // the workspace's own radar warnings, sample rate cards and diesel prices land a few seconds after the shipments (#879):
  // count once the last of them is saved and nothing more has come for 3 s
  await expect.poll(() => page.evaluate(() => (localStorage.getItem('fourpl-os-local-v1') ?? '').includes('RATECARD_PUBLISHED')), { timeout: 20_000, message: 'sample rate cards saved' }).toBe(true);
  await expect(async () => {
    const n = await originalEvents(page);
    await page.waitForTimeout(3_000);
    expect(await originalEvents(page)).toBe(n);
  }).toPass({ timeout: 30_000 });
  const before = await originalEvents(page);

  // make a branch and open it
  await page.getByRole('button', { name: 'Branches' }).click();
  const panel = page.getByRole('dialog', { name: 'Branches' });
  await expect(panel).toContainText('Nothing leaves a branch');
  await panel.getByLabel('Branch name').fill('Friday truck');
  await panel.getByRole('button', { name: 'Make the branch and open it' }).click();
  const bar = page.getByRole('status', { name: 'Working in a branch' });
  await expect(bar).toContainText('Branch: Friday truck', { timeout: 30_000 });
  await expect(bar).toContainText('Nothing done here leaves this browser');
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 30_000 });

  // work in it: plan a load from the sample orders
  await page.evaluate(() => (location.hash = 'orders'));
  if (!(await main.locator('tbody input[type=checkbox]').count())) await main.getByRole('button', { name: /sample orders/i }).first().click();
  await main.locator('tbody input[type=checkbox]').first().check();
  await main.getByRole('button', { name: /^Plan load/ }).click();
  const plan = page.getByRole('dialog');
  await plan.getByRole('button', { name: 'Plan load' }).click();
  await expect(plan).toHaveCount(0);
  await expect(bar).toContainText('Branch: Friday truck');

  // move it on ten days: the simulator plays what happens, labelled as simulated
  await bar.getByRole('button', { name: 'Move on 10 days' }).click();
  await expect(bar).toContainText('Moved on 10 days', { timeout: 30_000 });
  await expect(bar).toContainText('is played by the simulator and is simulated');
  await expect(bar.getByRole('button', { name: 'Move on 10 days' })).toBeEnabled({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(await originalEvents(page), 'the branch wrote nothing to the workspace').toBe(before);
  // while the branch itself did gain events, simulated ones among them
  const inBranch = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('fourpl-branch-br_'))!;
    const docs = Object.values(JSON.parse(localStorage.getItem(key) ?? '{}')) as { kind?: string; event?: { source: string }; events?: { source: string }[] }[];
    const evs = docs.flatMap((d) => (d?.event ? [d.event] : (d?.events ?? [])));
    return { all: evs.length, sim: evs.filter((e) => e.source === 'sim').length };
  });
  expect(inBranch.all, 'the load and the ten days are in the branch').toBeGreaterThan(1);
  expect(inBranch.sim, 'the simulator played the ten days in the branch').toBeGreaterThan(0);

  // back to the workspace: not one event more than before
  await bar.getByRole('button', { name: 'Back to Sandbox' }).click();
  await expect(bar).toHaveCount(0, { timeout: 30_000 });
  await page.evaluate(() => (location.hash = 'tower'));
  await expect(main.getByText('Active shipments', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  expect(await originalEvents(page), 'the workspace gained no event from the branch').toBe(before);
  // the branch is still listed, to open again
  await page.getByRole('button', { name: 'Branches' }).click();
  await expect(page.getByRole('list', { name: 'Branches in this browser' })).toContainText('Friday truck');
  expect(app.errors).toEqual([]);
});
