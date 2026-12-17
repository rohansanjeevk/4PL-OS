// Payables and cash (#124): approved carrier invoices become payable, a payment run is drafted and approved.
import { test, expect, loadDemo } from './fixtures';

test('approved invoices are paid through a run a person approves', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = page.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await page.getByRole('button', { name: 'Payables & cash' }).click();
  await expect(page.getByTestId('pay-summary')).toContainText(/[1-9]\d* payables?/, { timeout: 30_000 });
  await expect(page.getByRole('table', { name: 'Cash by week' })).toContainText('and anything overdue');
  await page.getByLabel('Days ahead').fill('90');
  await page.getByRole('button', { name: 'Draft a payment run' }).click();
  const run = page.getByTestId('pay-run').first();
  await expect(run).toContainText('Draft: needs approval');
  await run.getByRole('button', { name: 'Approve the run' }).click();
  await expect(run).toContainText('Approved by');
  await expect(page.getByText('Nothing is paid from here')).toBeVisible();
  expect(app.errors).toEqual([]);
});
