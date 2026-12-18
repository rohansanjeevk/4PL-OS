import { test, expect, loadDemo } from './fixtures';

test('dock and yard models load on demand and close cleanly', async ({ app }) => {
  const { page } = app;
  test.skip(!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))), 'WebGL2 unavailable');
  const files: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\.(drc|ktx2)$/.test(path)) files.push(path);
  });
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Docks', exact: true }).click();
  const docks = page.getByLabel('Dock appointments');
  await docks.getByRole('button', { name: 'Use sample dock records' }).click();
  const open = docks.getByRole('button', { name: 'Show simulated 3D dock' });
  await expect(open).toBeVisible({ timeout: 30_000 });
  expect(files).toHaveLength(0);
  await open.click();
  await expect(docks.getByText('Dock model ready.')).toBeVisible();
  expect(files.some(path => path.endsWith('.ktx2'))).toBe(true);
  expect(files.filter(path => path.endsWith('.drc'))).toHaveLength(3);
  await page.getByRole('tab', { name: 'Yard twin' }).click();
  await expect(docks.getByText('Yard model ready.')).toBeVisible();
  const canvas = docks.getByRole('img', { name: 'Simulated yard' }).locator('canvas');
  await expect(canvas).toBeVisible();
  await docks.getByRole('button', { name: 'Close simulated 3D yard' }).click();
  await expect(canvas).toHaveCount(0);
});
