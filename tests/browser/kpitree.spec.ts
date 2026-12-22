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
  // on a phone each value sits under its measure's name, with no sideways scrolling (#1025)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(lines.locator('[data-node="onTime"]')).toContainText(/\d+\.\d% \(/);
  expect(await lines.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  const past = await lines.locator('[data-node] > div').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth).length);
  expect(past, 'cells past the right edge').toBe(0);
  await page.screenshot({ path: test.info().outputPath('kpi-390.png') });
  expect(app.errors).toEqual([]);
});
