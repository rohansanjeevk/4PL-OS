// The live warehouse (#516, slice 6): the team's own client stored at one of its sites, a notice counted in with the
// handheld scanner, put away, picked and dispatched, with nothing made up on the way; and the scanner fits a phone.
import { test, expect } from './fixtures';

test('live warehouse: a notice scanned in, put away, picked and dispatched', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open();
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'tower'));
  await page.getByPlaceholder('Registered name').fill('Acme Foods Pvt Ltd');
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(page.locator('main')).toContainText('Acme');
  await page.evaluate(() => (location.hash = 'network'));
  await page.getByRole('button', { name: 'Warehouse for customers', exact: true }).or(page.getByRole('tab', { name: 'Warehouse for customers' })).first().click();
  const view = page.getByLabel('Warehouse for customers');
  await expect(view).toContainText('No warehouse customers yet');
  // nothing of the practice warehouse is offered here
  await expect(view.getByRole('button', { name: 'Load the practice warehouse' })).toHaveCount(0);

  const site = view.getByRole('form', { name: 'Site locations' });
  await site.locator('select').selectOption('BHW');
  await site.getByLabel('Aisles').fill('1');
  await site.getByLabel('Bays an aisle').fill('2');
  await site.getByLabel('Levels').fill('2');
  await site.getByRole('button', { name: 'Save the site' }).click();
  const customer = view.getByRole('form', { name: 'Warehouse customer' });
  await expect(customer.locator('select').nth(1)).toContainText('Bhiwandi', { timeout: 30_000 });
  await customer.locator('select').nth(0).selectOption({ label: 'Acme Foods Pvt Ltd' });
  await customer.locator('select').nth(1).selectOption('BHW');
  await customer.getByLabel('Storage, ₹ a pallet a day').fill('25');
  await customer.getByLabel('Handling, ₹ a pallet').fill('100');
  await customer.getByRole('button', { name: 'Save the customer' }).click();

  const notice = view.getByRole('form', { name: 'New notice' });
  await notice.locator('select').selectOption({ label: 'Acme Foods Pvt Ltd' }, { timeout: 30_000 });
  await notice.getByLabel('Their reference').fill('ACME-IN-7');
  await notice.getByLabel('Expected on').fill('2027-01-04');
  await notice.getByLabel('Notice item 1').fill('BISCUIT-24');
  await notice.getByLabel('Notice pallets 1').fill('2');
  await notice.getByLabel('Notice units 1').fill('100');
  await notice.getByRole('button', { name: 'Save the notice' }).click();
  await expect(page.getByTestId('wms-asn')).toContainText('ACME-IN-7', { timeout: 30_000 });

  // the handheld scanner, on a phone's width
  await page.setViewportSize({ width: 390, height: 844 });
  await view.getByRole('button', { name: 'Open the handheld scanner' }).click();
  const scanner = view.getByRole('region', { name: 'Handheld scanner' });
  const said = page.getByTestId('wms-scan-said');
  const scan = async (code: string) => {
    await scanner.getByLabel('Scan or type a code').fill(code);
    await scanner.getByLabel('Scan or type a code').press('Enter');
  };
  await scan('acme-in-7');
  await expect(said).toContainText('Acme Foods Pvt Ltd');
  await scan('BISCUIT-24');
  await scan('BISCUIT-24');
  await expect(said).toContainText('2 of 2');
  await scanner.getByRole('button', { name: 'Save what was counted' }).click();
  await expect(said).toContainText('ACME-IN-7 received', { timeout: 30_000 });
  await scanner.getByRole('button', { name: 'Put away', exact: true }).click();
  await scan('A01-01-1');
  await expect(said).toContainText('Scan the pallet first');
  for (const location of ['A01-01-1', '4PL-LOC|BHW|A01-02-1']) {
    await scan('BISCUIT-24');
    await expect(said).toContainText('Now scan its location');
    await scan(location);
    await expect(said).toContainText('put away in', { timeout: 30_000 });
  }
  await expect(scanner).toContainText('Nothing is waiting at the dock');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(wide).toBeLessThanOrEqual(4);
  await page.setViewportSize({ width: 1280, height: 800 });

  const pick = view.getByRole('form', { name: 'New pick list' });
  await pick.locator('select').first().selectOption({ label: 'Acme Foods Pvt Ltd' });
  await pick.getByLabel('Order reference').fill('ACME-SO-1');
  await pick.getByLabel('Pick item 1').fill('BISCUIT-24');
  await pick.getByLabel('Pick pallets 1').fill('1');
  await pick.getByLabel('Pick units 1').fill('50');
  await pick.getByRole('button', { name: 'Save the pick list' }).click();
  await scanner.getByRole('button', { name: 'Pick', exact: true }).click();
  await scanner.getByRole('button', { name: /ACME-SO-1/ }).click({ timeout: 30_000 });
  await expect(page.getByTestId('wms-scan-next')).toContainText('A01-01-1');
  await scan('A01-02-1');
  await expect(said).toContainText('take the oldest first, from A01-01-1');
  await scan('A01-01-1');
  await expect(said).toContainText('picked from A01-01-1', { timeout: 30_000 });
  const list = page.getByTestId('wms-pick').filter({ hasText: 'ACME-SO-1' });
  await list.getByLabel('Shipment for ACME-SO-1').fill('LR 4471');
  await list.getByRole('button', { name: 'Dispatch', exact: true }).click();
  await expect(list).toContainText('dispatched against LR 4471', { timeout: 30_000 });
  await expect(view).toContainText('1 warehouse customer, 1 pallet stored');
  await expect(view).not.toContainText(/practice|simulated/i);
  expect(app.errors).toEqual([]);
});
