// Carton labels and piece counts (#390): labels print for a shipment's pieces, a count of all but one shows one
// missing, recording it raises an exception, and a full count clears it.
import { test, expect } from './fixtures';

test('labels printed, a short count recorded and an exception raised', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => {
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => void ((window as unknown as { printed: number }).printed += 1);
  });
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.getByLabel('Status').selectOption('In transit');
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: 'Pieces', exact: true }).click();
  const labels = aside.getByRole('region', { name: 'Labels' });
  await expect(labels).toBeVisible();
  await labels.getByRole('button', { name: /^Print \d+ labels?/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  const n = await aside.getByTestId('piece-label').count();
  expect(n).toBeGreaterThan(1);
  await expect(aside.getByTestId('piece-label').first().getByRole('img', { name: /QR code 4PL1\// })).toBeVisible();
  await labels.getByLabel('Label size').selectOption('label');
  await expect(aside.getByTestId('piece-label').first()).toBeVisible();

  const scan = aside.getByRole('region', { name: 'Count the pieces' });
  await scan.getByLabel('Hand-over').selectOption('delivery');
  await scan.getByRole('button', { name: 'Practice: scan all but one' }).click();
  await expect(scan.getByTestId('piece-count')).toContainText(`${n - 1} of ${n} pieces scanned, 1 missing`);
  // a stranger code is set apart, a repeat counted once
  await scan.getByLabel('Scanned code').fill('not-ours');
  await scan.getByRole('button', { name: 'Add' }).click();
  await expect(scan).toContainText('not a 4PL OS label');
  await scan.getByRole('button', { name: 'Record the delivery count' }).click();
  await expect(scan).toContainText(`Delivery count recorded: ${n - 1} of ${n}, 1 missing.`);
  await expect(aside.getByRole('table', { name: 'Counts recorded' })).toContainText('1 missing');
  await expect(aside).toContainText('1 piece missing at delivery');

  // the last label typed in, as a hand scanner would, after all the others: the full count clears it
  const last = (await aside.getByTestId('piece-label').last().getByRole('img').getAttribute('aria-label'))!.replace('QR code ', '');
  await scan.getByRole('button', { name: 'Practice: scan all but one' }).click();
  await scan.getByLabel('Scanned code').fill(last);
  await scan.getByLabel('Scanned code').press('Enter');
  await expect(scan.getByTestId('piece-count')).toContainText(`${n} of ${n} pieces scanned, none missing`);
  await scan.getByRole('button', { name: 'Record the delivery count' }).click();
  await expect(aside).not.toContainText('1 piece missing at delivery');
  expect(app.errors).toEqual([]);
});
