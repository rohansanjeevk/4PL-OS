// Orders, Carrier scorecards (#1428): a carrier never sent a tender has no acceptance rate, and on time is the plain count.
import { test, expect, loadDemo } from './fixtures';

test('carrier scorecards show what was recorded, and nothing where nothing was', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Carrier scorecards', exact: true }).click();
  const row = page.getByRole('row', { name: /Rhine Haulage/ });
  const cell = (i: number) => row.getByRole('cell').nth(i);
  await expect(cell(6)).toHaveText('0');
  await expect(cell(7)).toHaveText('—');
  await expect(cell(4)).toContainText(/^\d+%\d+ to \d+%$/);
  expect(app.errors).toEqual([]);
});
