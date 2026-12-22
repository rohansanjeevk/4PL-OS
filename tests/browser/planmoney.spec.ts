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

  const cycleText = await demand.getByText(/planning cycle \d{4}-\d{2}/).first().textContent();
  const cycle = cycleText?.match(/planning cycle (\d{4}-\d{2})/)?.[1];
  if (!cycle) throw new Error('No monthly planning cycle');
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
  // A saved monthly cycle scenario carries its client and assumption into the money plan.
  const cycleTab = page.locator('main').getByRole('button', { name: 'IBP monthly cycle', exact: true });
  if (!(await cycleTab.isVisible())) await page.locator('main').getByRole('button', { name: /^More \(/ }).click();
  await cycleTab.click();
  const cyclePanel = page.getByRole('region', { name: 'IBP monthly cycle' });
  await cyclePanel.getByText('Open a cycle', { exact: true }).click();
  await cyclePanel.getByLabel('Month', { exact: true }).fill(cycle);
  await cyclePanel.getByRole('button', { name: 'Open cycle' }).click();
  await cyclePanel.getByPlaceholder('Scenario name').fill('Client growth');
  await cyclePanel.getByPlaceholder('Source reference').fill('Practice plan');
  await cyclePanel.getByPlaceholder('Assumption and scope').fill('Practice estimate');
  await cyclePanel.getByLabel('Scenario low').fill('70');
  await cyclePanel.getByLabel('Scenario middle').fill('80');
  await cyclePanel.getByLabel('Scenario high').fill('90');
  await cyclePanel.getByRole('button', { name: 'Save scenario' }).click();
  await cyclePanel.getByLabel('Scenario to update').selectOption({ label: 'Client growth' });
  const clientSelect = cyclePanel.getByLabel('Volume scenario client');
  const client = await clientSelect.locator('option').nth(1).getAttribute('value');
  if (!client) throw new Error('No client in the practice plan');
  await clientSelect.selectOption(client);
  await cyclePanel.getByLabel('Cycle volume change percent').fill('10');
  await cyclePanel.getByPlaceholder('Volume assumption').fill('Practice customer demand grows');
  await cyclePanel.getByRole('button', { name: 'Save volume assumption' }).click();
  await expect(cyclePanel.getByRole('article').filter({ hasText: 'Client growth' })).toContainText('Practice customer demand grows');
  await page.getByRole('button', { name: 'Plan in money', exact: true }).click();
  await page.getByLabel('Saved cycle scenario').selectOption({ label: `Client growth · ${client} · 10%` });
  await expect(page.getByTestId('money-total')).toContainText('Practice customer demand grows');
  await expect(page.getByTestId('money-scenario')).toContainText('Base estimate: revenue');
  expect(app.errors).toEqual([]);
});
