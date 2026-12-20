// The customs tariff at eight digits (#460): the sample schedule imported under Master data → Customs tariff with its
// date and source, the specific-duty row refused, a lookup saying the level it used, an exemption added, and an import
// shipment's landed cost using the tariff with its date, falling back with the level shown, and the exemption claimed.
import { test, expect } from './fixtures';

test('the tariff is imported with its date, looked up by level, and used by landed cost with a claimed exemption', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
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

  await app.open('network');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: 'Customs tariff', exact: true }).click();
  const tm = main.getByTestId('tariff-master');
  await expect(tm).toContainText('No tariff imported in this workspace');
  await expect(tm.getByRole('region', { name: 'How duty is worked out' })).toContainText('together ₹30,980');

  // the sample schedule: date and source filled for practice, the specific duty refused
  await tm.getByRole('button', { name: 'Import the tariff from Excel' }).click();
  const imp = tm.getByRole('region', { name: 'Import the tariff' });
  await imp.getByRole('button', { name: 'Try a sample file' }).click();
  await expect(imp.getByRole('table', { name: 'Problems by row' })).toContainText('specific duty');
  await expect(imp.getByLabel('Where the schedule came from')).toHaveValue(/Sample schedule/);
  await imp.getByRole('button', { name: 'Save 10 tariff lines' }).click();
  await expect(imp.getByRole('status')).toContainText('as a sample schedule');
  await expect(tm.getByRole('note')).toContainText(/In use: a sample schedule.*dated .*10 lines/);

  // lookup by level
  const look = tm.getByLabel('Look up a tariff code');
  await look.fill('8418.10.10');
  await expect(tm.getByTestId('tariff-hit')).toContainText('8418.10.10 at 8 digits (tariff item): basic duty 20%');
  await look.fill('8418.99.00');
  await expect(tm.getByTestId('tariff-hit')).toContainText('8418 at 4 digits (heading)');

  // an exemption notification
  const ex = tm.getByRole('form', { name: 'Exemption' });
  await ex.getByLabel('Notification').fill('99/2026-Customs (sample)');
  await ex.getByLabel('Codes it covers').fill('8418');
  await ex.getByLabel('Basic duty %').fill('5');
  await ex.getByRole('button', { name: 'Add notification' }).click();
  await expect(tm.getByRole('table', { name: 'Exemption notifications' })).toContainText('basic duty 5%');

  // an import from China: the sample document gives HS 8418.10 at six digits
  await page.evaluate(() => (location.hash = 'shipments'));
  await main.getByLabel('Filter shipments').fill('Shanghai');
  await main.getByLabel('Status').selectOption('In transit');
  await main.locator('tbody tr').first().click();
  const aside = page.locator('aside');
  await aside.getByRole('button', { name: /^Documents/ }).click();
  await aside.getByRole('button', { name: 'Attach a document' }).click();
  await aside.getByRole('button', { name: 'Use a sample document' }).click();
  await aside.getByRole('button', { name: 'Read with rules and attach' }).click();
  const landed = aside.getByRole('region', { name: 'Landed cost' });
  await expect(landed).toContainText('Basic customs duty');
  await expect(landed).toContainText(/8418\.10 at 6 digits \(subheading\).*tariff dated/);
  await expect(landed).toContainText('not in the tariff at eight digits: the rate at 6 digits is used');
  await expect(landed).toContainText('differ; the highest');
  await expect(landed).toContainText('Sample customs tariff (made up, sandbox only) dated');

  // claim the exemption: the rate drops and the normal rate is shown beside it
  const claim = landed.getByLabel('Claim notification 99/2026-Customs (sample)');
  await claim.click();
  await expect(claim).toBeChecked();
  await expect(landed.getByTestId('landed-exemption')).toContainText('Without it: basic duty 20%');
  await expect(landed).toContainText('5% of the assessable value');
  expect(app.errors).toEqual([]);
});
