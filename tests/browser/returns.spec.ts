// Returns (#131): sample returns give rates and SLAs with their ranges, and a new return for a delivered shipment
// is authorised by a person and moved through pickup, receipt, inspection and disposal to a charge.
import { test, expect, loadDemo } from './fixtures';

test('returns: sample rates and SLAs, a return requested, authorised and moved to disposal', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Returns', exact: true }).click();
  const view = page.getByLabel('Returns desk');
  await view.getByRole('button', { name: 'Add sample returns' }).click();
  await expect(view).toContainText('Includes sample returns: practice data, not real.', { timeout: 30_000 });
  await expect(page.getByTestId('ret-Return rate, 90 days')).toHaveText(/\d+(\.\d)?%/);
  await expect(view).toContainText(/\d+(\.\d)?% to \d+(\.\d)?% of \d+ shipments/);
  await expect(page.getByRole('table', { name: 'Returns list' })).toContainText(/Damaged in transit|Faulty|Wrong item sent|No longer needed/);
  await expect(page.getByRole('table', { name: 'Return rate by client' })).toContainText(/ of \d/);

  const form = page.getByRole('form', { name: 'Request a return' });
  const ship = form.getByLabel('Delivered shipment');
  await ship.selectOption({ index: 1 });
  await form.getByLabel('Reason').selectOption('faulty');
  // the newest delivered shipment whose units have not all come back already
  for (let i = 1; i <= 6; i++) {
    await ship.selectOption({ index: i });
    await form.getByRole('button', { name: 'Request return' }).click();
    await page.waitForTimeout(500);
    if (/Return requested for/.test((await view.getByRole('status').textContent()) ?? '')) break;
  }
  await expect(view.getByRole('status')).toContainText('Return requested for');
  const detail = page.getByTestId('return-detail');
  await detail.getByRole('button', { name: 'Authorise' }).click();
  await expect(view.getByRole('status')).toContainText('Nothing has been sent to the client or the carrier');
  await expect(detail).toContainText('RMA-');
  for (const step of ['Record pick up', 'Record receive', 'Record inspect', 'Record dispose of']) {
    await detail.getByRole('button', { name: step }).click();
    await expect(view.getByRole('status')).not.toContainText('before the step');
  }
  await expect(detail.getByRole('button', { name: /^Record / })).toHaveCount(0);
  await expect(page.getByTestId('return-charge')).toHaveText(/₹[\d,]+|No return rate for this client/);
  await expect(detail).toContainText('never added to the charge');
  expect(app.errors).toEqual([]);
});
