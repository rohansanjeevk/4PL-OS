// Rankings among peers (#207): percentiles with ranges in like-for-like groups, by lane, carrier, carrier on lane and client.
import { test, expect, loadDemo } from './fixtures';

test('peers: percentiles with ranges among like-for-like peers', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: '90 days', exact: true }).click();
  await page.getByRole('button', { name: 'Peers', exact: true }).click();
  const view = page.locator('[aria-label="Peers"].scroll-y');
  await expect(view).toContainText('Practice data');
  for (const kind of ['Lanes', 'Carriers', 'Carriers on each lane', 'Clients']) {
    await view.getByRole('button', { name: kind, exact: true }).click();
    const any = view.getByRole('img', { name: /^\d+ \(\d+ to \d+\)$/ }).first();
    await expect(any.or(view.getByText('No peer groups to rank'))).toBeVisible();
  }
  await view.getByRole('button', { name: 'Carriers on each lane', exact: true }).click();
  const pick = view.getByLabel('One carrier');
  const first = await pick.locator('option').nth(1).getAttribute('value');
  if (first) {
    await pick.selectOption(first);
    await expect(view.locator('table').first()).toBeVisible();
  }
  await view.getByLabel('Measure').selectOption('delay');
  await expect(view).toContainText(/Median delivery against plan|No peer groups/);
  expect(app.errors).toEqual([]);
});
