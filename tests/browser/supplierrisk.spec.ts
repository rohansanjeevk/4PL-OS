// Supplier risk beyond tier 1 (#419): in the sandbox, a sample map puts a tier 2 and a tier 3 supplier behind a
// tier 1 site with a closure at tier 2; the order lines at risk list the tier 1 supplier, the items, the client
// and cover from stock, each shipment at risk gets an exception, and a loop in the map is refused.
import { test, expect, loadDemo } from './fixtures';

test('supplier risk: a closure at a tier 2 supplier lists the lines at risk and raises an exception', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Supplier risk/ }).click();
  const view = page.getByLabel('Supplier risk');
  await expect(page.getByTestId('supply-none')).toBeVisible();
  await view.getByRole('button', { name: 'Use a sample supplier map' }).click();
  const risk = page.getByTestId('supply-risk').first();
  await expect(risk).toContainText('Closure at Sample component maker (tier 2)', { timeout: 30_000 });
  await expect(risk).toContainText(/Sample component maker \(tier 2\) → /);
  const lines = risk.getByRole('table', { name: 'Order lines at risk' });
  await expect(lines.getByRole('row').nth(1)).toBeVisible();
  await expect(lines).toContainText(/\d+(\.\d)? d|no rate on record/);
  await expect(view).toContainText('the sample suppliers and closure are made up');
  await expect(page.getByRole('button', { name: /^Supplier risk \(\d+ lines\)/ })).toBeVisible();
  // a loop: the tier 3 mill already supplies the tier 2 maker, so the maker cannot supply the mill
  await view.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Sample component maker (tier 2)' });
  await view.getByLabel('Supplies', { exact: true }).selectOption({ label: 'Sample raw material mill (tier 3)' });
  await view.getByRole('button', { name: 'Add link' }).click();
  await expect(view.getByRole('status')).toContainText('This link would make a loop');
  // the exception on the shipment at risk
  await app.open('exceptions');
  await page.getByLabel('Rule').selectOption({ label: 'Disruption at a supplier up the chain' });
  await expect(page.getByText(/Closure at Sample component maker \(tier 2\) puts \d+ order lines? at risk/).first()).toBeVisible({ timeout: 30_000 });
  expect(app.errors).toEqual([]);
});
