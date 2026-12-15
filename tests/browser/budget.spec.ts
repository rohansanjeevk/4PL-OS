// SLA budget: the tower shows each client's on-time target and the late deliveries the month can still
// absorb; a row opens to the shipments most likely to use it; a target can be agreed per client.
import { test, expect } from './fixtures';

test('SLA budget per client on the tower', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => (location.hash = 'tower'));
  const panel = page.locator('section[aria-label="SLA budget"]');
  const table = panel.getByRole('table', { name: 'SLA budget by client' });
  await expect(table).toContainText('Can still absorb');
  await expect(table).toContainText(/On track|At risk|Target out of reach|Nothing due/);
  const first = table.locator('tbody tr').first();
  await first.locator('td').first().click();
  await expect(table).toContainText(/Shipments due this month|No shipment of/);
  await first.getByRole('button', { name: /% default|% agreed/ }).click();
  await first.getByRole('textbox').fill('97');
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(table.locator('tbody tr').first()).toContainText('97% agreed');
  await panel.getByRole('button', { name: 'Check against the twin' }).click();
  await expect(panel).toContainText('Chances from the twin');
  expect(app.errors).toEqual([]);
});
