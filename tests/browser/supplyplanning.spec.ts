// Supply planning (#713): practice demand gives a demand plan, practice supply sources give a constrained plan with
// gaps, a gap's options are costed and one is chosen, and a supplier's confirmation and proposal are recorded.
import { test, expect, loadDemo } from './fixtures';

test('supply planning: practice demand, the constrained plan, a gap, an option and supplier replies', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');

  // practice demand
  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  const demand = page.getByLabel('Demand planning', { exact: true });
  await expect(demand.getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });
  await demand.getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });

  // the supply plan
  await page.getByRole('button', { name: 'Supply planning', exact: true }).click();
  const view = page.getByLabel('Supply planning', { exact: true });
  await expect(page.getByTestId('supply-basis')).toContainText('consensus demand plan', { timeout: 30_000 });
  await expect(page.getByTestId('supply-simulated')).toBeVisible();
  await expect(page.getByTestId('supply-gaps-summary')).toContainText('No gaps');
  await view.getByRole('button', { name: 'Add practice supply sources' }).click();
  await expect(page.getByTestId('supply-msg')).toContainText('practice supply sources (simulated)', { timeout: 30_000 });
  await expect(page.getByTestId('supply-sources')).toContainText('(simulated)');
  const grid = page.getByRole('table', { name: 'Supply plan' });
  await expect(grid.getByRole('row')).toHaveCount(7); // header and two lane families at three sites
  await expect(grid).toContainText('Inbound from suppliers');

  // a gap and its options
  const summary = page.getByTestId('supply-gaps-summary');
  await expect(summary).toContainText(/\d+ gaps?: [\d,]+ units short/);
  await expect(summary).toContainText('0 with an option chosen');
  const gapRow = page.getByRole('table', { name: 'Gaps by period' }).getByRole('row').filter({ hasText: 'KES-AC-15' }).filter({ hasText: 'supplier' }).first();
  await expect(gapRow).toContainText('Suppliers can supply');
  await gapRow.getByRole('button', { name: 'Options' }).click();
  const options = page.getByRole('table', { name: 'Options to close the gap' });
  await expect(options.getByRole('row')).toHaveCount(5);
  await expect(options).toContainText('est.');
  await expect(options).toContainText('stock cost assumptions');
  const site = options.getByRole('row').filter({ hasText: 'Another site' });
  await expect(site).toContainText('Supply from');
  await site.getByRole('button', { name: 'Choose' }).click();
  await expect(site).toContainText('Chosen by', { timeout: 15_000 });
  await expect(summary).toContainText('1 with an option chosen');
  await expect(summary).toContainText('(estimate)');

  // supplier commitments: a confirmation, then a proposal that moves the plan
  const commits = page.getByRole('table', { name: 'Commitments' });
  await expect(page.getByTestId('supply-commit-summary')).toContainText('0 with a reply');
  const first = commits.getByRole('row').nth(1);
  await first.getByRole('button', { name: 'Record reply' }).click();
  const form = page.getByTestId('supply-reply');
  await expect(form).toContainText('on behalf of');
  await form.getByRole('button', { name: 'Save the reply' }).click();
  await expect(first).toContainText('Confirmed', { timeout: 15_000 });
  await expect(page.getByTestId('supply-commit-summary')).toContainText('1 with a reply');

  const before = await page.getByRole('table', { name: 'Gaps by period' }).getByRole('row').count();
  const second = commits.getByRole('row').filter({ hasText: 'Awaiting a reply' }).filter({ hasText: 'KES-RF-340' }).last();
  await second.getByRole('button', { name: 'Record reply' }).click();
  await form.getByLabel('Reply').selectOption('proposed');
  await form.getByRole('button', { name: 'Save the reply' }).click();
  await expect(form).toContainText('Say what the supplier proposed and why.');
  await form.getByLabel('Quantity').fill('0');
  await form.getByLabel('Note').fill('Line shut for maintenance');
  await form.getByRole('button', { name: 'Save the reply' }).click();
  await expect(page.getByTestId('supply-commit-summary')).toContainText('1 with a change proposed', { timeout: 15_000 });
  await expect(page.getByRole('table', { name: 'Gaps by period' })).toContainText('proposed 0');
  expect(await page.getByRole('table', { name: 'Gaps by period' }).getByRole('row').count()).toBeGreaterThan(before);
  expect(app.errors).toEqual([]);
});
