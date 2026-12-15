// Analytics explorer and explain (ported from smoke17.py and smoke18.py): definitions open from a tile,
// grouping and comparison with verdicts, a drill-through that matches its cell, the hand-off to Shipments,
// and "why did it move" with its split and journey stages.
import { test, expect, loadDemo } from './fixtures';

test('explore, drill, hand off, and explain a figure', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'How is On-time rate calculated?' }).first().click();
  await expect(main.getByRole('note')).toContainText(/on time/i);
  await main.getByRole('button', { name: 'Explore', exact: true }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  await main.getByLabel('Group by').selectOption('carrier');
  await main.getByLabel('Compare with the').check();
  await expect(main).toContainText(/no clear change|a real decline|a real improvement|too few shipments to say|moves with volume and mix/);
  const row = main.locator('tbody tr').nth(1);
  const cell = row.locator('td').nth(1).locator('button');
  const said = Number((await cell.innerText()).replace(/[^\d]/g, ''));
  await cell.click();
  const drill = main.locator('section').filter({ hasText: /shipments?/ }).last();
  await expect(drill).toBeVisible();
  const handoff = main.getByRole('button', { name: /Open (these|the) \d+ in Shipments|in Shipments/ }).first();
  const n = Number(/(\d+)/.exec(await handoff.innerText())?.[1] ?? said);
  expect(n).toBe(said);
  await handoff.click();
  await expect(page).toHaveURL(/#shipments/);
  await expect(main.locator('span.tnum.ml-auto')).toContainText(`${said} of`);
  await main.getByRole('button', { name: 'Remove this filter' }).click();

  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Dashboard' }).click();
  await main.getByRole('button', { name: 'Why did it move?' }).first().click();
  await expect(main.getByLabel('Figure to explain')).toHaveValue(/.+/);
  await expect(main.locator('section').first().locator('p').first()).not.toBeEmpty();
  const anyway = main.getByRole('button', { name: 'Show the split anyway' });
  if (await anyway.count()) await anyway.click();
  await expect(main.locator('section').first().locator('tbody tr').first()).toBeVisible();
  await expect(main.locator('[aria-label="Hours by stage of the journey, actual against planned"]')).toBeVisible();
  expect(app.errors).toEqual([]);
});
