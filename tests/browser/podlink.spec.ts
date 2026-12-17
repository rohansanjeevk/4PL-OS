// Delivery links for drivers (#152) need the standalone app signed in to Supabase. In the Claude artifact and for
// practice shipments the shipment screen offers no link and no empty driver section.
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
  await expect(aside.getByLabel('Proof of delivery from the driver')).toHaveCount(0);
});
