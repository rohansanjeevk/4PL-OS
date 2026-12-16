// Review after the incident (#98): once a plan is approved, the ops room shows how it is turning out against
// what it expected, with a verdict per approved move, provisional until its shipments have delivered.
import { test, expect, loadDemo } from './fixtures';

test('an approved plan shows its review against what it expected', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'ops'));
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  const approve = main.getByRole('button', { name: /^Approve / });
  await expect(approve).toBeVisible({ timeout: 90_000 });
  await approve.click();
  const review = main.getByTestId('plan-review');
  await expect(review).toBeVisible({ timeout: 30_000 });
  await expect(review).toContainText('Review after the incident');
  await expect(review).toContainText(/provisional|final/);
  await expect(review).toContainText(/Nothing has delivered yet|delivered\. The plan expected about/);
  expect(app.errors).toEqual([]);
});
