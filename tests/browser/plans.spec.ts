// Plans (#495): in the artifact there is no sign-up and no plan. Practising as a 4PL shows no Plan panel (no plan, no
// limits, as before); practising as a shipper shows it under Sim & data, saying plans apply to the live workspace only.
import { test, expect, loadDemo } from './fixtures';

test('the Plan panel appears for a shipper and says practice has no limits', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const main = page.locator('main');
  await expect(main.getByRole('region', { name: 'Roles' })).toBeVisible();
  await expect(main.locator('section[aria-label="Plan"]')).toHaveCount(0);
  await page.getByLabel('Practise as').selectOption('shipper');
  const plan = main.locator('section[aria-label="Plan"]');
  await expect(plan).toContainText('Plans apply to the live workspace only');
  await expect(plan.getByLabel('Plan to move to')).toHaveCount(0);
  await page.getByLabel('Practise as').selectOption('4pl');
  await expect(plan).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
