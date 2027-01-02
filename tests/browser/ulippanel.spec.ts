import { test, expect, loadDemo } from './fixtures';

test('ULIP-style practice shows a simulated status and a refused reference', async ({ app }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.page.evaluate(() => (location.hash = 'data'));
  const box = app.page.getByTestId('practice-readers');
  const row = box.getByRole('row').filter({ hasText: 'ULIP-style status' });
  await expect(row).toContainText('not a ULIP specification');
  await row.getByRole('button', { name: 'Load ULIP-style status sample', exact: true }).click();
  const result = box.getByTestId('practice-reader-ulip');
  await expect(result).toContainText('Milestone PICKED_UP at INNSA');
  await expect(result).toContainText('simulated, not posted');
  await expect(result).toContainText('Consignment must uniquely match a simulated shipment');
  expect(app.errors).toEqual([]);
});
