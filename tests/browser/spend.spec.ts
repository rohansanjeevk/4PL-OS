// Freight spend (#206): approved invoices broken down, leakage listed, and a typed-in market index against contracts.
import { test, expect, loadDemo } from './fixtures';

test('freight spend: breakdown of approved invoices and a typed-in market index', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await page.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const approve = page.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(approve).toBeEnabled({ timeout: 30_000 });
  await approve.click();
  await app.open('analytics');
  await page.getByRole('button', { name: 'Freight spend', exact: true }).click();
  const view = page.locator('[aria-label="Freight spend"].scroll-y');
  await expect(view).toContainText('Internal: never shown to a client');
  await expect(page.getByTestId('spend-summary')).toContainText(/Approved spend₹[\d,]+/, { timeout: 30_000 });
  await expect(page.getByRole('img', { name: 'Approved freight spend by month' })).toBeVisible();
  const t = page.getByRole('table', { name: 'Spend breakdown' });
  await expect(t.getByRole('row').nth(1)).toContainText('%');
  await view.getByRole('button', { name: 'Charge type', exact: true }).click();
  await expect(t).toContainText('Base freight');
  await view.getByRole('button', { name: 'Enter a market figure' }).click();
  const form = page.getByLabel('New market figure');
  await form.getByLabel('Source').fill('Weekly container index');
  await form.getByLabel('Unit').selectOption({ label: 'per 40ft container' });
  await form.getByLabel('Value').fill('2000');
  await form.getByLabel('Currency').selectOption('USD');
  await form.getByRole('button', { name: 'Save' }).click();
  const b = page.getByTestId('benchmarks');
  await expect(b).toContainText('Weekly container index');
  await expect(b).toContainText(/per 40ft container, for \d+ \w+ \d{4}/);
  await expect(b).toContainText(/market|No rate card on this lane/);
  expect(app.errors).toEqual([]);
});
