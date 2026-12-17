// Targets on any measure (#205): an admin adds a target, the list shows standing from the forecast, and removes it.
import { test, expect, loadDemo } from './fixtures';

test('targets: add a target, see whether it will be met, remove it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Targets', exact: true }).click();
  const view = page.locator('[aria-label="Targets"].scroll-y');
  await expect(view).toContainText('Practice data');
  await expect(page.getByTestId('targets-summary')).toContainText('unlikely to be met');
  await view.getByRole('button', { name: 'Add a target' }).click();
  const form = page.getByLabel('New target');
  await form.getByLabel('Target for').selectOption('all');
  await form.getByLabel('Target value').fill('80');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(view.getByText('Target saved.')).toBeVisible();
  const row = page.getByRole('table', { name: 'Target list' }).getByRole('row').filter({ hasText: 'All shipments' });
  await expect(row).toContainText('≥ 80');
  await expect(row).toContainText(/Likely to be met|Uncertain|Unlikely to be met|Not enough weeks to tell/);
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(row).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
