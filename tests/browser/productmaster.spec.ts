// The product master (#462): Network → Master data → Items. An item typed in is listed and checked as it is typed;
// the sample spreadsheet imports with its bad row named; the guesses by type of goods are shown as assumptions.
import { test, expect } from './fixtures';

test('items are typed in, imported from a sheet and listed with the guesses by type of goods', async ({ app }) => {
  const { page } = app;
  test.setTimeout(90_000);
  await app.open('network');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('button', { name: 'Items', exact: true }).click();
  const pm = main.getByTestId('product-master');
  await expect(pm).toContainText('Plans list every item packed on a guess');
  await expect(pm).toContainText('simulator items use made-up sample sizes');

  // half a size is refused as it is typed
  const form = pm.getByRole('form', { name: 'Item' });
  await form.getByLabel('SKU').fill('ACME-1');
  await form.getByLabel('Length m').fill('0.5');
  await expect(form).toContainText('give length, width and height together');
  await expect(form.getByRole('button', { name: 'Add item' })).toBeDisabled();
  await form.getByLabel('Width m').fill('0.4');
  await form.getByLabel('Height m').fill('0.3');
  await form.getByLabel('Stack height').fill('4');
  await form.getByRole('button', { name: 'Add item' }).click();
  await expect(pm.getByRole('status')).toContainText('ACME-1 saved');
  await expect(pm.getByRole('table', { name: 'Items' })).toContainText('carton, 0.5 × 0.4 × 0.3 m');

  // the sample sheet: every simulator item plus one with only a type of goods; the row with half a size is named
  await pm.getByRole('button', { name: 'Import items from Excel' }).click();
  const imp = pm.getByRole('region', { name: 'Import items' });
  await imp.getByRole('button', { name: 'Try a sample file' }).click();
  await expect(imp.getByRole('table', { name: 'Problems by row' })).toContainText('give length, width and height together');
  const save = imp.getByRole('button', { name: /^Save \d+ items$/ });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(imp.getByRole('status')).toContainText(/items added/);
  const items = pm.getByRole('table', { name: 'Items' });
  await expect(items).toContainText('KES-RF-340');
  await expect(items).toContainText('no size: guess for Household appliances');

  // the guesses by type of goods, as assumptions
  const cats = pm.getByRole('region', { name: 'Types of goods' });
  await expect(cats).toContainText('Assumptions, not measurements');
  await expect(cats).toContainText('250 kg per cbm');
  expect(app.errors).toEqual([]);
});
