// Duty financing (#1283, sandbox slice): a simulated import with duty assessed is shown a practice offer from a
// simulated lender, labelled illustrative; a person requests it and nothing is sent, borrowed or paid.
import { test, expect, loadDemo } from './fixtures';

test('duty financing: practice offer labelled simulated, a person requests it, nothing is paid', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Payables & cash' }).click();
  const panel = main.getByTestId('dutyfin');
  await expect(panel).toContainText('Simulated lender and illustrative terms');
  await expect(panel).toContainText('nothing is sent, borrowed or paid');
  const row = panel.getByTestId('dutyfin-row').first();
  await expect(row).toContainText('simulated, illustrative');
  await expect(row).toContainText('Illustrative amount plus fee');
  await expect(row).toContainText('nothing is owed');
  await row.getByRole('button', { name: 'Request the practice offer' }).click();
  await expect(row).toContainText('Requested by');
  await expect(row).toContainText('Illustrative amount plus fee');
  await expect(row).toContainText('Nothing was sent, borrowed or paid');
  expect(app.errors).toEqual([]);
});
