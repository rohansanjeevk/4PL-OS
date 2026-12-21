// Cargo insurance (#514), in the sandbox: a shipment gets a quote from the simulated partner priced on the lane's
// record, the shipper accepts on the partner's page (simulated), the policy is stored and listed on the claims desk.
// The live workspace has no partner and says why.
import { test, expect, loadDemo } from './fixtures';

test('cargo insurance: a practice quote, a policy, and none in live', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');
  await main.locator('tbody tr').first().click();
  const box = page.locator('aside').getByTestId('cargo-insurance');
  await expect(box).toContainText('Practice: the partner, its prices and policies are simulated');
  await box.getByLabel('Cargo value in rupees').fill('12');
  await box.getByRole('button', { name: 'Get a quote' }).click();
  await expect(box.getByRole('status')).toContainText('The cargo value is from ₹1,000');
  await box.getByLabel('Cargo value in rupees').fill('8,00,000');
  await box.getByLabel('Goods').selectOption('electronics');
  await box.getByRole('button', { name: 'Get a quote' }).click();
  await expect(box.getByTestId('insurance-quote')).toContainText(/Premium ₹[\d,]+ for cover of ₹8,00,000/);
  await expect(box.getByTestId('insurance-quote')).toContainText('An estimate by the practice partner');
  await box.getByRole('button', { name: 'Accept on the partner’s page (simulated)' }).click();
  await expect(box.getByTestId('insurance-policy')).toContainText(/Policy PRAC-\w+ with Practice insurance partner \(simulated\): cover ₹8,00,000/);
  await expect(box).toContainText(/No damage or shortage claim is open|claim/);
  // the claims desk lists the policy
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Claims/ }).click();
  const ledger = main.getByTestId('insurance-ledger');
  await expect(ledger.locator('tbody tr')).toHaveCount(1);
  await ledger.getByRole('button', { name: 'Record the partner’s statement' }).click();
  await expect(ledger).toContainText(/PRAC-STMT-\d{4}-\d{2}: commission ₹[\d,]+ \(internal, simulated\)/);
  // live: no partner
  await page.getByRole('button', { name: 'Live', exact: true }).click();
  await page.evaluate(() => (location.hash = 'audit'));
  await expect(main.getByTestId('insurance-ledger')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
