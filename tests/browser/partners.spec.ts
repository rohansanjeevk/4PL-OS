// Carrier and supplier onboarding (#130): sample documents leave one carrier blocked, an admin lifts the block
// with a reason, a document and a checklist tick are recorded, and supplier performance shows with ranges.
import { test, expect, loadDemo } from './fixtures';

test('partners: a lapsed document blocks a carrier until an admin lifts it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Partners/ }).click();
  const view = page.getByLabel('Partners');
  await expect(page.getByTestId('partner-summary')).toContainText('0 blocked from new bookings');
  await view.getByRole('button', { name: 'Use sample documents' }).click();
  await expect(page.getByTestId('partner-summary')).toContainText(/[1-9]\d* blocked from new bookings/, { timeout: 30_000 });
  await expect(view).toContainText('the documents are sample records');
  const carriers = page.getByRole('table', { name: 'Carriers' });
  await expect(carriers).toContainText('Carrier liability insurance: expired');
  await expect(page.getByRole('button', { name: /^Partners \(\d+ blocked\)/ })).toBeVisible();
  const blocked = carriers.getByRole('row').filter({ hasText: 'Blocked' }).first();
  await blocked.getByPlaceholder('Reason to lift the block').fill('Broker confirmed cover; certificate on its way');
  await blocked.getByRole('button', { name: 'Lift for 14 days' }).click();
  await expect(carriers).toContainText('Block lifted until');
  await expect(carriers).toContainText('Broker confirmed cover');
  // a document and a tick on the first carrier
  await carriers.getByRole('row').nth(1).getByRole('button').first().click();
  const detail = page.getByTestId('partner-detail');
  await detail.getByLabel('Document name').fill('Goods in transit cover');
  await detail.getByLabel('Expires on').fill('2029-06-30');
  await detail.getByRole('button', { name: 'Add' }).click();
  await expect(detail).toContainText('Goods in transit cover');
  await detail.getByLabel('Bank details verified').click();
  await expect(detail.getByLabel('Bank details verified')).toBeChecked();
  const suppliers = page.getByRole('table', { name: 'Suppliers' });
  await expect(suppliers).toContainText(/Ships from /);
  await expect(suppliers).toContainText(/\d+% \(\d+% to \d+%\), \d+ of \d+/);
  expect(app.errors).toEqual([]);
});
