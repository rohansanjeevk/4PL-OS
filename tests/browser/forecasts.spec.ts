// Forecasts for every measure (#204): the book's next 8 weeks with a range and coverage, a chart, and slices.
import { test, expect, loadDemo } from './fixtures';

test('forecasts: next weeks with ranges and coverage, by slice', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Forecasts', exact: true }).click();
  const view = page.locator('[aria-label="Forecasts"].scroll-y');
  await expect(view).toContainText('Practice data');
  const main = page.getByTestId('fc-main');
  const empty = view.getByText('Not enough weeks to forecast');
  await expect(main.or(empty)).toBeVisible();
  if (await main.count()) {
    await expect(main).toContainText(/Next week: .+ \(.+ to .+\)/);
    await expect(main).toContainText(/past weeks inside their range|too few past weeks to check the range/);
    await expect(page.getByRole('img', { name: /On-time rate: past weeks and forecast/ })).toBeVisible();
  }
  await view.getByLabel('Measure', { exact: true }).selectOption('shipments');
  await expect(page.getByTestId('fc-main').or(empty)).toBeVisible();
  await view.getByRole('button', { name: 'Client', exact: true }).click();
  const t = page.getByRole('table', { name: 'Forecasts by slice' });
  if (await t.count()) {
    await t.getByRole('row').nth(1).getByRole('button').click();
    await expect(view.getByRole('button', { name: 'Show all shipments' })).toBeVisible();
  }
  expect(app.errors).toEqual([]);
});
