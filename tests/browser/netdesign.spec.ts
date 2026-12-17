// Network design (#181): the Twin's Network design tab compares today's layout with the best layouts found
// within the service and carbon limits, and lists the route of each flow in the chosen one.
import { test, expect, loadDemo } from './fixtures';

test('network design compares layouts and shows each flow’s route', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('twin');
  await page.getByRole('tab', { name: 'Network design' }).click();
  const nd = page.getByTestId('netdesign');
  await expect(nd).toBeVisible();
  await page.getByLabel('Window').selectOption('182');
  const side = nd.getByRole('table', { name: 'Layouts side by side' });
  await expect(side).toContainText('Today');
  await expect(side).toContainText('Yearly cost (internal)');
  await expect(side).toContainText('On time, estimate');
  await expect(side).toContainText('CO2e a year, estimate');
  await expect(nd.getByTestId('netdesign-verdict')).toContainText('layouts tried');
  await expect(nd.getByRole('table', { name: 'Flows and routes' }).locator('tbody tr').first()).toBeVisible();
  await page.getByLabel('Carbon limit').selectOption('none');
  await expect(side).toContainText('Today');
  await expect(nd).toContainText('Nothing here changes the live network');
  await expect(nd.getByRole('list', { name: 'Assumptions' })).toContainText('sample figures');
  expect(app.errors).toEqual([]);
});
