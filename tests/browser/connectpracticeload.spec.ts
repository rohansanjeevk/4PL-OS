import { test, expect, loadDemo } from './fixtures';

test('a failed system-practice sample load shows a plain error, not a result', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.route(/\/sappractice\.[^/]+\.js(?:\?.*)?$/, (route) => route.abort());
  await loadDemo(app);
  await app.open('intake');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Connect your data' }).first().click();
  const plan = main.getByTestId('connection-plan');
  await plan.getByRole('checkbox', { name: 'SAP', exact: true }).check();
  await plan.getByRole('button', { name: 'Try a sample from SAP S/4HANA' }).click();
  await expect(plan.getByRole('alert')).toContainText('Could not load this practice sample. Reload this page, then try again.');
  await expect(plan.getByTestId('connect-practice-sap')).toHaveCount(0);
  // Chromium may log the intentionally aborted chunk request; uncaught page errors remain failures.
  expect(app.errors.filter((e) => !e.startsWith('console: Failed to load resource: net::ERR_FAILED'))).toEqual([]);
});
