import { test, expect, loadDemo } from './fixtures';

test('selected systems show simulated sample candidates and refusals', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('intake');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Connect your data' }).first().click();
  const plan = main.getByTestId('connection-plan');
  await plan.getByRole('checkbox', { name: 'SAP', exact: true }).check();
  await plan.getByRole('checkbox', { name: 'Oracle OTM', exact: true }).check();
  await plan.getByRole('button', { name: 'Try a sample from SAP S/4HANA' }).click();
  await expect(plan.getByTestId('connect-practice-sap')).toContainText('Order SIM-SO-1');
  await expect(plan.getByTestId('connect-practice-sap')).toContainText('Refused from a deliberately broken sample');
  await plan.getByRole('button', { name: 'Try a sample from Oracle OTM' }).click();
  await expect(plan.getByTestId('connect-practice-otm')).toContainText('Planned shipment SAMPLE-REF');
  await expect(plan.getByTestId('connect-practice-otm')).toContainText('simulated');
  expect(app.errors).toEqual([]);
});
