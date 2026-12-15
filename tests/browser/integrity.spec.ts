// Tamper-evident history: seal every shipment's history, verify it intact, watch a changed copy fail with
// the first broken link named, and verify one shipment from its event log.
import { test, expect } from './fixtures';

test('histories are sealed, verify intact, and a changed copy is caught', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'data'));
  const sec = page.locator('main section[aria-label="History integrity"]');
  await sec.getByRole('button', { name: 'Verify every history' }).click();
  await expect(sec).toContainText(/never sealed/);
  await sec.getByRole('button', { name: 'Seal every history' }).click();
  await expect(sec).toContainText(/Sealed \d+ shipment histor/, { timeout: 60_000 });
  await sec.getByRole('button', { name: 'Verify every history' }).click();
  await expect(sec).toContainText('None broken', { timeout: 60_000 });
  await sec.getByRole('button', { name: 'Alter a copy and verify it' }).click();
  await expect(sec).toContainText('has been changed since it was sealed');
  // one shipment, from its event log
  await page.evaluate(() => (location.hash = 'shipments'));
  await page.locator('main tbody tr').first().click();
  await page.locator('aside').getByRole('button', { name: /^Event log/ }).click();
  await page.locator('aside').getByRole('button', { name: 'Verify this history' }).click();
  await expect(page.locator('aside')).toContainText(/Intact: \d+ events match the seal/);
  await expect(page.locator('aside')).toContainText('History sealed');
  expect(app.errors).toEqual([]);
});
