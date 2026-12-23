// Automated warehouse (#278, #279, #280): the site as a goods-to-person automated layout, drawn live in 3D by openflow3d,
// labelled simulated, with seeded hours whose figures carry a range.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('automated warehouse: 3D view, editable layout and seeded figures with ranges', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  await page.locator('[aria-label="Warehouse twin"].scroll-y').getByRole('button', { name: 'Use sample layouts' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('tab', { name: 'Automated (3D)' }).click();
  const view = page.getByLabel('Automated warehouse', { exact: true });
  await expect(view).toContainText('Simulated: an automated goods-to-person layout');
  // the 3D view mounts a canvas, or says plainly that it could not start
  await expect(view.locator('canvas').or(view.getByText('The 3D view could not start'))).toBeVisible({ timeout: 30_000 });
  await view.getByRole('button', { name: 'Plan' }).click();
  await view.getByRole('button', { name: '60×' }).click();
  await view.getByLabel('Pick stations', { exact: true }).fill('3');
  await view.getByRole('button', { name: /Run \d+ seeded hours/ }).click();
  const measures = page.getByLabel('Automated measures');
  await expect(measures).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('table', { name: 'Figure' })).toContainText(/Lines picked per hour\s*\d+/);
  // #279: each machine's busy share, the bottleneck (or room to spare), what is left waiting, and the seeds
  await expect(page.getByRole('table', { name: 'Equipment' })).toContainText(/Pick station 1\s*\d+%\s*\d+% to \d+%/);
  await expect(page.getByRole('table', { name: 'Equipment' })).toContainText('Shuttle, level 1');
  await expect(page.getByRole('table', { name: 'Bottleneck' }).or(page.getByTestId('auto-no-bottleneck'))).toBeVisible();
  await expect(page.getByRole('table', { name: 'Waiting' })).toContainText('Order lines waiting for a station');
  await expect(page.getByRole('table', { name: 'Staffed and automated' })).toContainText(/Lines picked per hour\s*[\d,]+ lines\s*[\d,]+ lines/);
  await expect(measures).toContainText('never added');
  await expect(page.getByTestId('auto-seed')).toContainText(/Seeds 7 to 11/);
  // #280: a what-if against the same seeds, and the worst outage
  const wi = page.getByLabel('Automated what-if');
  await wi.getByLabel('Order rate').selectOption('2');
  await wi.getByLabel('Machine out').selectOption('aisle/lift/1');
  await wi.getByRole('button', { name: 'Run against the baseline' }).click();
  const cmp = page.getByRole('table', { name: 'What-if against the baseline' });
  await expect(cmp).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('auto-whatif')).toContainText('orders ×2, Lift out out for 30 min from minute 10');
  await expect(cmp).toContainText(/Lines picked per hour.*follows the orders/);
  await wi.getByRole('button', { name: 'Find the machine that hurts most' }).click();
  await expect(page.getByTestId('auto-worst-done')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('table', { name: 'Worst outages' })).toContainText(/Lift|Shuttle|Pick station/);
  expect(app.errors).toEqual([]);
});
