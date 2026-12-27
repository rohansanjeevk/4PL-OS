// Landed cost comparison (#499): options for one item costed to the buyer's site, every total an estimate, the
// cheapest marked, the incoterm deciding what is in the price, and bad inputs named.
import { test, expect, loadDemo } from './fixtures';

test('compare landed cost: two practice options, the cheapest marked, incoterms and inputs checked', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Compare landed cost' }).click();
  const view = page.getByTestId('landed-compare');
  await expect(view).toContainText('Every total is an estimate for a future order.');
  await expect(page.getByTestId('landed-simulated')).toContainText('Practice data');
  await expect(page.getByTestId('landed-option')).toHaveCount(2);
  // a freight quote typed in prices the first option whatever rate cards the lane has
  await view.getByLabel('Option 1 freight from').selectOption('entered');
  await view.getByLabel('Option 1 freight quote in rupees').fill('150000');
  const results = page.getByTestId('landed-results');
  await expect(results).toContainText('Landed cost (estimate)');
  await expect(results).toContainText(/₹[\d.,]+ (lakh|cr)|₹[\d,]+/);
  await expect(page.getByTestId('landed-cheapest')).toHaveCount(1);
  await expect(results).toContainText('Insurance (assumption)');
  // the second option is CIF: freight and insurance are in the price; DDP puts the duty there too
  await expect(results.locator('tr', { hasText: 'Freight paid by you' })).toContainText('In the price');
  await view.getByLabel('Option 2 incoterm').selectOption('DDP');
  await expect(results.locator('tr', { hasText: 'Duties and taxes (estimate)' })).toContainText('In the price');
  // a third option, then bad inputs are named
  await view.getByRole('button', { name: 'Add an option' }).click();
  await expect(page.getByTestId('landed-option')).toHaveCount(3);
  await expect(results).toContainText('The price a unit must be more than zero.');
  await expect(results.locator('tr', { hasText: 'Goods (quote)' }).locator('td').last()).toHaveText('—');
  await view.getByLabel('Holding, % a year').fill('');
  await expect(view).not.toContainText('NaN');
  await view.getByLabel('Quantity, units').fill('0');
  await expect(view).toContainText('The quantity must be more than zero.');
});
