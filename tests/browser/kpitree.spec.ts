// KPI tree (#208): the top measures with ranges and verdicts, drill-down to shipments, and a client version with no cost.
import { test, expect, loadDemo } from './fixtures';

test('kpi tree: drill down to shipments, client version carries no cost', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: '90 days', exact: true }).click();
  await page.getByRole('button', { name: 'KPI tree', exact: true }).click();
  const view = page.locator('[aria-label="KPI tree"].scroll-y');
  await expect(view).toContainText('Practice data');
  const lines = page.getByRole('tree', { name: 'KPI tree lines' });
  await expect(lines).toContainText('On-time rate');
  await expect(lines).toContainText('Cost per kg');
  await expect(lines.locator('[data-node="onTime"]')).toContainText(/\d+\.\d% \(\d+\.\d% to \d+\.\d%\)/);
  await page.getByRole('button', { name: 'Open On-time rate' }).click();
  await expect(page.getByRole('button', { name: 'Open By journey stage' })).toBeVisible();
  const mode = lines.locator('[data-node^="onTime/"]').first();
  await mode.getByRole('button', { name: /shipments$/ }).click();
  const chips = page.getByLabel(/^Shipments behind /);
  await expect(chips.getByRole('button').first()).toBeVisible();
  await view.getByRole('button', { name: 'Client-safe (no cost)' }).click();
  await expect(lines).not.toContainText('Cost per kg');
  await expect(lines).not.toContainText('internal');
  await expect(lines).toContainText('Emission intensity');
  expect(app.errors).toEqual([]);
});
