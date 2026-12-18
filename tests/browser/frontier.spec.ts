// The trade-off frontier (#244): after the room convenes, the plans at a range of budgets show as a frontier.
import { test, expect, loadDemo } from './fixtures';

test('ops room: the trade-off frontier for a plan', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /Convene the room/ }).first().click({ timeout: 20_000 });
  const panel = page.getByLabel('Trade-off');
  await expect(panel).toBeVisible({ timeout: 60_000 });
  await panel.getByRole('button', { name: 'Show the trade-off' }).click();
  await expect(panel.getByRole('img', { name: 'Late deliveries against the cost of the moves' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('frontier-pick')).toContainText(/moves for ₹[\d,]+: late deliveries/);
  await expect(page.getByTestId('frontier-pick')).toContainText('this is the room’s plan');
  expect(app.errors).toEqual([]);
});
