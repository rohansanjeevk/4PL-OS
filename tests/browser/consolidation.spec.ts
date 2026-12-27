// The consolidation finder groups open orders that could share a container or truck, shows the saving and
// the cost of waiting, and plans a group as one load only when a person asks.
import { test, expect } from './fixtures';

test('open orders that could travel together are offered, and planned on request', async ({ app }) => {
  const { page } = app;
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 3; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  // a batch still arriving would add orders to a group after it was read
  await expect(main.getByRole('heading', { name: '42 orders waiting for a load' })).toBeVisible();
  const panel = main.locator('section[aria-label="Could travel together"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(/\d+ groups? of open orders, about ₹[\d,]+ cheaper/);
  await expect(panel).toContainText('Nothing is merged until you plan it');
  const before = await main.getByRole('button', { name: /^Loads & tenders/ }).innerText();
  const first = panel.locator('div.rounded-\\[5px\\]').first();
  await expect(first).toContainText(/saves ₹/);
  await expect(first).toContainText('to spare');
  const n = await first.locator('tbody tr').count();
  expect(n).toBeGreaterThanOrEqual(2);
  await first.getByRole('button', { name: 'Plan as one load' }).click();
  const dialog = page.getByText(new RegExp(`Plan a load · .* · ${n} orders`));
  await expect(dialog).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /^Plan load$|^Plan and start tendering$/ }).click();
  await expect(main.getByRole('button', { name: /^Loads & tenders \(\d+\)/ })).toBeVisible();
  expect(await main.getByRole('button', { name: /^Loads & tenders/ }).innerText()).not.toBe(before);
  expect(app.errors).toEqual([]);
});
