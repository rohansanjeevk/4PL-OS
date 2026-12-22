// Delivery links for drivers (#152) need the standalone app signed in to Supabase. In the Claude artifact and for
// practice shipments the shipment screen offers no link; the only thing in the driver section of a practice shipment
// with nothing from a driver is the sandbox's sample photos button (#954).
import { test, expect, loadDemo } from './fixtures';

test('the artifact build offers no delivery link on a practice shipment', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Status').selectOption('Delivered');
  await main.locator('tbody tr').first().click();
  const aside = page.getByRole('complementary', { name: /^Shipment / });
  await expect(aside).toBeVisible();
  await expect(aside.getByRole('button', { name: 'Delivery link for the driver' })).toHaveCount(0);
  const pod = aside.getByLabel('Proof of delivery from the driver');
  await expect(pod.getByRole('button', { name: 'Attach sample driver photos (simulated)' })).toBeVisible();
  await expect(pod.getByRole('button', { name: /link for the driver/ })).toHaveCount(0);
  await expect(pod).not.toContainText('Nothing from the driver yet');
});
