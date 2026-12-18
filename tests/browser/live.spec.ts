// Live workspace and My work (ported from smoke16.py): sandbox data stays out of Live, a hand-registered
// shipment and a new client stay out of the sandbox, the simulator is off in Live, and a shift handover.
import { test, expect } from './fixtures';

test('two workspaces kept apart, and a handover', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(main.locator('h1').first()).toBeVisible();
  await page.evaluate(() => (location.hash = 'mywork'));
  await page.getByRole('button', { name: 'Hand over my shift' }).click();
  await page.getByRole('button', { name: 'Save handover' }).click();
  await expect(page.getByText('Earlier handovers')).toBeVisible();

  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'tower'));
  await expect(page.getByRole('button', { name: 'Guided demo' })).toHaveCount(0);
  await page.getByPlaceholder('Registered name').fill('Acme Foods Pvt Ltd');
  await page.getByRole('button', { name: 'Add client' }).click();
  await expect(main).toContainText('Acme');
  await page.getByRole('button', { name: 'New shipment' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Create shipment' }).click();
  await expect(dlg.locator('ul.bg-amberbg')).toBeVisible();
  await dlg.getByLabel('Gross weight (kg)').fill('8400');
  await dlg.getByLabel('Reference number').fill('MAEU123456789');
  const leg1 = dlg.locator('[aria-label="Leg 1"]');
  await leg1.locator('select').nth(0).selectOption('ocean');
  await leg1.locator('select').nth(1).selectOption('MAEU');
  await leg1.locator('select').nth(2).selectOption('CNSHA');
  await leg1.locator('select').nth(3).selectOption('INNSA');
  await expect(dlg.getByLabel('Customs clearance on arrival')).toBeChecked();
  await dlg.getByRole('button', { name: 'Create shipment' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(page.locator('aside').getByText('MAEU123456789').first()).toBeVisible();

  await page.evaluate(() => (location.hash = 'data'));
  await expect(page.getByText('The simulator is off in the live workspace')).toBeVisible();
  // no sample carrier files or emails built from real shipments (#289)
  await page.evaluate(() => (location.hash = 'intake'));
  await main.getByRole('button', { name: 'Import a file', exact: true }).click();
  await expect(main.getByText('Sample files are built only in the sandbox')).toBeVisible();
  await expect(main.getByRole('button', { name: 'Ocean (DCSA)' })).toHaveCount(0);
  await main.getByRole('button', { name: 'Read email', exact: true }).click();
  await expect(main.getByRole('button', { name: 'Use a sample carrier email' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Sandbox', exact: true }).click();
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(main).not.toContainText('MAEU123456789');
  await expect(main.getByLabel('Client')).not.toContainText('Acme');
  expect(app.errors).toEqual([]);
});
