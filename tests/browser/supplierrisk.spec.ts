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

// Inbound purchase orders (#497): sample orders with one refused row, practice supplier answers, a late line with the
// transit assumption stated, and the late line under stock at risk. Links need the team database, so the sandbox says so.
test('inbound purchase orders: sample orders, practice answers, and late lines under stock at risk', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Supplier risk/ }).click();
  const box = page.getByTestId('inbound');
  await expect(page.getByTestId('inbound-none')).toBeVisible();
  await expect(box).toContainText('7 days in transit (an assumption');
  await box.getByRole('button', { name: 'Use sample purchase orders' }).click();
  await expect(page.getByTestId('inbound-po')).toHaveCount(4);
  await expect(box.getByRole('status')).toContainText('4 purchase orders imported');
  await expect(box.getByRole('status')).toContainText('refused');
  await expect(box).toContainText('The sample purchase orders and their answers are made up');
  await expect(box).toContainText('Links to suppliers are made in the live workspace');
  await box.getByRole('button', { name: 'Add practice supplier answers' }).click();
  await expect(box.getByTestId('inbound-line').filter({ hasText: /late, \d/ }).first()).toBeVisible();
  await expect(box.getByTestId('inbound-line').filter({ hasText: 'on track' }).first()).toBeVisible();
  await expect(box.getByTestId('inbound-line').filter({ hasText: 'no word' }).first()).toBeVisible();
  // a manual word from the supplier
  await page.getByTestId('inbound-po').first().getByRole('button', { name: 'Record what the supplier said' }).click();
  const form = page.getByLabel('Record what the supplier said');
  await form.getByLabel('Quantity shipped').fill('99999');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toContainText('the quantity shipped is from 0 to');
  await page.evaluate(() => (location.hash = 'tower'));
  await expect(page.getByTestId('stock-inbound-late')).toContainText(/Not yet shipped by suppliers: \d+ purchase order lines? will miss/);
  await expect(page.getByTestId('stock-inbound-late')).toContainText('7 days in transit assumed');
  expect(app.errors).toEqual([]);
});
