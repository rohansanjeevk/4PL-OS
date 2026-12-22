// Demand planning (#712): practice sales history gives a forecast with a range for every series, a change with a
// reason moves the consensus plan, and accuracy and value added show once a practice month with a final plan closes.
import { test, expect, loadDemo } from './fixtures';

test('demand planning: practice history, an override, the final plan and accuracy', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  const view = page.getByLabel('Demand planning', { exact: true });
  await expect(view.getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });
  await view.getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });
  await expect(page.getByTestId('demand-simulated')).toBeVisible();
  const table = page.getByRole('table', { name: 'Consensus plan' });
  await expect(table.getByRole('row')).toHaveCount(18, { timeout: 30_000 }); // header and 17 series
  await expect(page.getByTestId('demand-plan-status')).toContainText('Draft');
  // every series has a range
  await expect(table.getByRole('row').nth(1)).toContainText(/\(\d[\d,.]*–\d[\d,.]*\)/);

  await table.getByRole('row').nth(1).getByRole('button', { name: 'Open' }).click();
  const detail = page.getByTestId('demand-detail');
  await expect(detail).toContainText('Mean absolute error on the last 6 months held out');
  await detail.getByRole('button', { name: 'Save the change' }).click();
  await expect(detail).toContainText('The new figure must be zero or more.');
  await detail.getByLabel('New figure').fill('4321');
  await detail.getByLabel('Note').fill('Festival promotion agreed');
  await detail.getByRole('button', { name: 'Save the change' }).click();
  await expect(detail.getByRole('table', { name: 'Plan by period' }).getByRole('row').nth(1)).toContainText('promotion: Festival promotion agreed (sales');
  await expect(table.getByRole('row').nth(1)).toContainText('4,321');
  await expect(table.getByRole('row').nth(1)).toContainText('changed');

  // a client's comment is a proposal: nothing moves until a planner accepts it (#733)
  const proposals = page.getByTestId('demand-proposals');
  await expect(proposals.getByTestId('demand-proposals-empty')).toBeVisible();
  await proposals.getByLabel('Proposed figure').fill('5000');
  await proposals.getByLabel('Client comment').fill('Festival listing confirmed');
  await proposals.getByRole('button', { name: 'Record the client’s comment' }).click();
  await expect(proposals.getByRole('table', { name: 'Proposals waiting' })).toContainText('Festival listing confirmed');
  await expect(table.getByRole('row').nth(1)).toContainText('4,321'); // still the planner's figure
  await proposals.getByRole('button', { name: 'Accept' }).click();
  await expect(proposals).toContainText('accepted by');
  await expect(table.getByRole('row').nth(1)).toContainText('5,000');
  await expect(detail.getByRole('table', { name: 'Plan by period' }).getByRole('row').nth(1)).toContainText('customer forecast: Festival listing confirmed');

  await expect(page.getByTestId('demand-accuracy-empty')).toBeVisible();
  await view.getByRole('button', { name: 'Finalise the plan' }).click();
  await expect(page.getByTestId('demand-plan-status')).toContainText('Final', { timeout: 30_000 });
  await view.getByRole('button', { name: 'Close a practice month' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('closed with its practice sales (simulated)', { timeout: 90_000 });
  const acc = page.getByTestId('demand-accuracy');
  await expect(acc).toBeVisible({ timeout: 30_000 });
  await expect(acc).toContainText('17 series-months closed with a final plan');
  await expect(acc.getByRole('table', { name: 'By SKU' })).toBeVisible();
  await expect(acc.getByRole('table', { name: 'By planner (periods they changed)' }).getByRole('row')).toHaveCount(2);
  // the next cycle is drafted
  await expect(page.getByTestId('demand-plan-status')).toContainText('Draft');
  expect(app.errors).toEqual([]);
});
