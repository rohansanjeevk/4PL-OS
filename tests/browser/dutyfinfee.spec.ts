import { test, expect, loadDemo } from './fixtures';

test('practice duty financing explains the full annualised fee', async ({ app }) => {
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  const main = app.page.locator('main');
  await main.getByRole('button', { name: 'Payables & cash' }).click();
  const comparison = main.getByTestId('practice-duty-fee-rate');
  await expect(comparison).toContainText('Current examples include a flat charge');
  await expect(comparison).toContainText('not APR or a real loan');
  await expect(comparison).toContainText('15.98% simple annualised fee (simulated)');
  expect(app.errors).toEqual([]);
});
