// Documents on the shipment: a document is attached and read, each difference from the booking is listed
// with both values side by side, an open difference raises an exception, and a person settles it.
import { test, expect, paperless } from './fixtures';

test('a document attached, read by rules, and its difference settled', async ({ app }) => {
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
  const ref = await paperless(page);
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Filter shipments').fill(ref);
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  await expect(aside).toContainText('No documents yet.');
  await aside.getByRole('button', { name: 'Attach a document' }).click();
  await aside.getByRole('button', { name: 'Use a sample document' }).click();
  await expect(aside.getByLabel('Document text')).toHaveValue(/Gross weight/);
  await aside.getByRole('button', { name: 'Read with rules and attach' }).click();
  await expect(aside).toContainText('1 difference from the booking to settle');
  await expect(aside).toContainText('Gross weight');
  // landed cost from the declared value (#103)
  const landed = aside.getByRole('region', { name: 'Landed cost' });
  await expect(landed).toContainText('Goods, declared');
  await expect(landed).toContainText('USD 48,200');
  await expect(landed).toContainText('not added into one total');
  // customs filing through a broker (#560): the sample document does not state the origin, so nothing is filed or guessed
  const customs = aside.getByTestId('customs-filing');
  await expect(customs).toContainText('never files directly');
  await expect(customs).toContainText('Not ready to file');
  await expect(customs).toContainText('the country of origin');
  await expect(aside.getByRole('button', { name: /^Documents \(1\)/ })).toBeVisible();
  await aside.getByLabel('Note on Gross weight').fill('Weighbridge ticket checked');
  await aside.getByRole('button', { name: 'Booking is right' }).click();
  await expect(aside).toContainText('no open differences');
  await expect(aside).toContainText(/the booking is right\. Weighbridge ticket checked/);
  expect(app.errors).toEqual([]);
});
