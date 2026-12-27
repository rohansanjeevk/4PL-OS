// Warehouse twin (#174): sample layouts, a simulated day with its bottleneck and ranges, and a what-if.
import { test, expect, loadDemo, movableClock } from './fixtures';

test('warehouse twin: a day with its bottleneck, and a what-if', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await movableClock(page);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  const view = page.locator('[aria-label="Warehouse twin"].scroll-y');
  await expect(view).toContainText('No site has a layout yet');
  await view.getByRole('button', { name: 'Use sample layouts' }).click();
  const base = page.getByTestId('wh-base');
  await expect(base).toContainText(/Orders loaded by their cut-off: \d+% \(\d+% to \d+%\)/, { timeout: 60_000 });
  await expect(base).toContainText('Busiest step:');
  await expect(view).toContainText('Simulated: every figure here comes from a model of the site');
  await expect(page.getByTestId('wh-day')).toContainText(/\d+ orders/);
  await expect(page.getByRole('table', { name: 'Steps' })).toContainText('Put away');
  await page.getByRole('button', { name: 'Peak day (140%)' }).click();
  await page.getByRole('button', { name: 'Run the what-if' }).click();
  await expect(page.getByTestId('wh-alt')).toContainText('What if: volume 140%', { timeout: 60_000 });
  await expect(page.getByTestId('wh-alt')).toContainText(/Orders loaded by their cut-off: \d+%/);
  // the what-if stays across a tick of the kernel's 20-second clock (#299)
  await page.clock.runFor(21_000);
  await expect(page.getByTestId('wh-alt')).toContainText('What if: volume 140%', { timeout: 1_000 });
  await page.getByRole('button', { name: 'Edit layout and roster' }).click();
  await expect(page.getByLabel('Layout and roster')).toContainText('typical figures until you enter the site’s own');
  expect(app.errors).toEqual([]);
});
