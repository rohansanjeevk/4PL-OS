// Background work (#311): the warehouse twin and the automated warehouse run in module workers loaded from the
// artifact folder, and their figures still appear.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('simulations run in background workers', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Warehouse twin', exact: true }).click();
  await page.locator('[aria-label="Warehouse twin"].scroll-y').getByRole('button', { name: 'Use sample layouts' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 60_000 });
  expect(workers.some((u) => /worker\.[0-9a-f]+\.js$/.test(u)), `workers started: ${workers.join(', ')}`).toBe(true);
  await page.getByRole('tab', { name: 'Automated (3D)' }).click();
  const wi = page.getByLabel('Automated what-if');
  await wi.getByRole('button', { name: 'Find the machine that hurts most' }).click();
  await expect(page.getByTestId('auto-worst-done')).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('table', { name: 'Worst outages' })).toContainText(/Lift|Shuttle|Pick station/);
  // the page answers while a search runs: the next search starts and the tabs still switch
  await wi.getByRole('button', { name: 'Find the machine that hurts most' }).click();
  await page.getByRole('tab', { name: 'A day' }).click();
  await expect(page.getByTestId('wh-base')).toBeVisible({ timeout: 5_000 });
  expect(app.errors).toEqual([]);
});
