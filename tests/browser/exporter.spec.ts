import { test, expect, paperless } from './fixtures';

test('compares exporter documents with both source passages', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect.poll(async () => {
    const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
    return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
  }, { timeout: 90_000 }).toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  const ref = await paperless(page);
  await page.evaluate(() => (location.hash = 'shipments'));
  await page.locator('main').getByLabel('Filter shipments').fill(ref);
  await page.locator('main tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  for (const [kind, text] of [['INVOICE', 'Commercial invoice\nNo. of packages: 100'], ['SHIPPING_BILL', 'Shipping bill\nNo. of packages: 110']]) {
    await aside.getByRole('button', { name: 'Attach a document' }).click();
    await aside.getByLabel('Kind of document').selectOption(kind);
    await aside.getByLabel('Document text').fill(text);
    await aside.getByRole('button', { name: 'Read with rules and attach' }).click();
  }
  const pack = aside.getByRole('region', { name: 'Exporter document pack' });
  await expect(pack).toContainText('No. of packages: 100');
  await expect(pack).toContainText('No. of packages: 110');
  await expect(pack).toContainText('Packing list');
  await expect(pack).toContainText('No customs filing or automatic classification');
  expect(app.errors).toEqual([]);
});
