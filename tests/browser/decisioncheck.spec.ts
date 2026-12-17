import { test, expect, loadDemo } from './fixtures';

test('a draft recovery plan compares checking first with deciding now', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'ops'));
  const main = page.locator('main');
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  const summary = main.locator('summary').filter({ hasText: 'Decision intelligence' });
  await expect(summary).toBeVisible({ timeout: 90_000 });
  await summary.click();
  const panel = summary.locator('..');
  await expect(panel).toContainText('Simulated shipments');
  await panel.locator('details summary').first().click();
  const row = panel.locator('details').first();
  await row.getByLabel('Chance the answer is yes').fill('50');
  await row.getByLabel('Cost of checking').fill('0');
  await row.getByLabel('Time to a reliable answer').fill('10');
  const cutoff = row.getByLabel('Time left to commit');
  await cutoff.fill('10');
  await expect(row).toContainText('No time to act');
  await cutoff.fill('30');
  await expect(row).toContainText('20 min left');
  await expect(row).toContainText('Break-even cost');
  await expect(main).toContainText('Awaiting your decision');
  expect(app.errors).toEqual([]);
});
