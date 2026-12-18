// Client billing (ported from smoke19.py): sample client rates, an invoice drafted, approved and voided,
// margin in the explorer, no margin in a client's report pack, and no sample rates in the live workspace.
import { test, expect, loadDemo } from './fixtures';

test('client billing from rates to an approved invoice, margin kept internal', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await expect(main.getByRole('button', { name: /^Rate cards \([1-9]/ })).toBeVisible();
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await main.getByRole('button', { name: 'Use sample client rates' }).click();
  const draft = main.getByRole('button', { name: /^Draft invoice \(\d+\)$/ }).first();
  await expect(draft).toBeVisible();
  const before = Number(/\((\d+)\)/.exec(await draft.innerText())![1]);
  expect(before).toBeGreaterThan(0);
  await draft.click();
  await expect(main.getByText('Draft: needs approval').first()).toBeVisible();
  await main.getByRole('button', { name: 'Approve', exact: true }).first().click();
  await expect(main.getByText(/^Approved by/).first()).toBeVisible();
  await main.getByRole('button', { name: 'Void' }).first().click();
  await expect(main.getByText('Void', { exact: true }).first()).toBeVisible();

  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: 'Explore', exact: true }).click();
  await main.getByRole('button', { name: 'Margin', exact: true }).click();
  await main.getByLabel('Group by').selectOption('client');
  await expect(main.locator('thead')).toContainText('Margin');
  await main.getByRole('button', { name: 'Client report pack' }).click();
  await main.getByLabel('Client', { exact: true }).selectOption({ index: 1 });
  await expect(main.locator('article')).toContainText('Headline numbers');
  // every on-time rate in the pack carries its range (#285)
  await expect(main.locator('article')).toContainText(/Delivered on time\s*\d+% \(\d+ of \d+; likely range \d+ to \d+%\)/);
  await expect(main.locator('article')).not.toContainText(/margin|revenue|freight cost/i);

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await expect(main.getByRole('button', { name: 'Use sample client rates' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
