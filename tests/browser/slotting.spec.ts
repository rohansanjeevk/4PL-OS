// Slotting (#175): with sample stock and a sample layout, the proposal shows walking saved; a re-slot is
// approved by a person and becomes the current slotting only when recorded as done.
import { test, expect, loadDemo } from './fixtures';

test('slotting: a proposal, its walking estimate, and a re-slot approved then done', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Stock by site' }).click();
  await page.getByLabel('Stock by site').getByRole('button', { name: 'Use sample stock records' }).click();
  await expect(page.getByTestId('inv-summary')).toContainText(/[1-9]\d* items/, { timeout: 30_000 });
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  await page.locator('[aria-label="Warehouse twin"].scroll-y').getByRole('button', { name: 'Use sample layouts' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Slotting' }).click();
  const view = page.getByLabel('Slotting', { exact: true });
  await expect(view).toContainText('not recorded, so items are assumed in item-code order');
  await view.getByRole('button', { name: 'Use a sample current slotting' }).click();
  await expect(view).toContainText('as recorded');
  await expect(page.getByTestId('slot-summary')).toContainText(/Now \d+ m · proposed \d+ m|walk to an average pick instead: \d+ m now, \d+ m after/);
  await expect(page.getByRole('table', { name: 'Moves' })).toContainText(/A\d\d-B\d\d-[FU]/);
  await view.getByRole('button', { name: 'Run the day with each slotting' }).click();
  await expect(page.getByTestId('slot-summary')).toContainText(/Pickers busy \d+% now, \d+% after/, { timeout: 60_000 });
  await view.getByRole('button', { name: 'Approve the re-slot' }).click();
  await expect(view).toContainText('Nothing moves from here');
  await view.getByRole('button', { name: 'Record as done' }).click();
  await expect(view).toContainText(/Proposed moves \(\d+\)/);
  expect(app.errors).toEqual([]);
});
