// The plan in money (#716): practice demand gives a plan, priced by client and lane family with ranges and marked
// simulated; a practice freight budget gives the variance split into volume, mix and rate; a what-if moves it.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('plan in money: the plan priced, a practice budget, volume, mix and rate, and a what-if', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');

  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  const demand = page.getByLabel('Demand planning', { exact: true });
  await expect(demand.getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });
  await demand.getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });

  await page.getByRole('button', { name: 'Plan in money', exact: true }).click();
  const view = page.getByLabel('Plan in money', { exact: true });
  await expect(page.getByTestId('money-basis')).toContainText('consensus demand plan', { timeout: 30_000 });
  await expect(page.getByTestId('money-simulated')).toBeVisible();
  await expect(view).toContainText('Internal: never shown to a client');
  await expect(page.getByTestId('money-total')).toContainText(/Revenue ₹.* · Cost ₹.* · Margin .*₹/);
  const byPeriod = page.getByRole('table', { name: 'Plan in money by period' });
  await expect(byPeriod.getByRole('row')).toHaveCount(13); // header and twelve months
  await expect(page.getByRole('table', { name: 'Plan in money by client and lane family' })).toContainText('Outbound from');
  await expect(page.getByTestId('money-notes')).toContainText('Not priced');

  // rate cards and client rates price the plan
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: 'Client billing' }).click();
  await page.getByRole('button', { name: 'Use sample client rates' }).click();
  await expect(page.getByRole('button', { name: 'Use sample client rates' })).toHaveCount(0, { timeout: 30_000 });
  await app.open('analytics');
  await page.getByRole('button', { name: 'Plan in money', exact: true }).click();
  await expect(page.getByRole('table', { name: 'Plan in money by client and lane family' })).toContainText(/₹[\d,.]+ \(/, { timeout: 30_000 });

  // a practice budget, split into volume, mix and rate
  await expect(page.getByTestId('money-budget-summary')).toContainText('0 of');
  await view.getByRole('button', { name: 'Add a practice budget' }).click();
  await expect(page.getByTestId('money-msg')).toContainText('practice freight budget (simulated)', { timeout: 30_000 });
  await expect(page.getByTestId('money-budget-summary')).not.toContainText(/^0 of/, { timeout: 15_000 });
  await expect(page.getByTestId('money-budget-summary')).toContainText(/[1-9]\d* split into volume, mix and rate/);
  const budget = page.getByRole('table', { name: 'Plan against budget' });
  await expect(budget.getByRole('row').nth(1)).toContainText('₹');

  // a what-if
  await view.getByLabel('Volume change, percent').fill('10');
  await expect(page.getByTestId('money-scenario')).toContainText('Against the consensus: margin');
  await expect(page.getByTestId('money-total')).toContainText('Volume +10%');
  expect(app.errors).toEqual([]);
});
