// Outside agents (#1389, #1468): in the sandbox, a fair practice deal on an
// open spot offer lands as a simulated spot bid a person can award, and the
// forged deal is refused. Nothing leaves the page.
import { test, expect, loadDemo } from './fixtures';

test('outside agents practice deal closes fair and refuses forged', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);

  // Open a practice spot offer first, so the agreement has somewhere to land.
  await page.evaluate(() => (location.hash = 'analytics'));
  await page.locator('main').getByRole('button', { name: 'Tenders', exact: true }).first().click();
  const spot = page.locator('main').getByRole('region', { name: 'Spot loads' });
  await expect(spot).toBeVisible({ timeout: 30_000 });
  const leg = spot.getByLabel('Load leg to offer');
  const value = await leg.locator('option').first().getAttribute('value');
  await leg.selectOption(value!);
  await spot.getByRole('button', { name: /^Offer to \d+ carriers$/ }).click();
  await expect(spot.locator('article').first()).toBeVisible({ timeout: 30_000 });

  await page.evaluate(() => (location.hash = 'data'));
  const box = page.getByTestId('outside-agents');
  await expect(box).toContainText('Outside agents (simulated)');
  await expect(box.getByLabel('Open spot offer')).toBeVisible({ timeout: 30_000 });
  await box.getByRole('button', { name: 'Run the fair agent deal', exact: true }).click();
  await expect(box).toContainText('written as a simulated spot bid', { timeout: 30_000 });
  await expect(box.getByTestId('outside-agent-fair')).toContainText('conversation outside-agent:');

  // The bid is on the offer in Spot loads, linked to its conversation, and a
  // person can award it.
  await page.evaluate(() => (location.hash = 'analytics'));
  await page.locator('main').getByRole('button', { name: 'Tenders', exact: true }).first().click();
  const spot2 = page.locator('main').getByRole('region', { name: 'Spot loads' });
  await expect(spot2).toContainText('Outside agent agreement (simulated)', { timeout: 30_000 });
  await expect(spot2.getByRole('button', { name: 'Award', exact: true }).first()).toBeEnabled();

  await page.evaluate(() => (location.hash = 'data'));
  await box.getByRole('button', { name: 'Run the forged messages deal', exact: true }).click();
  const forged = box.getByTestId('outside-agent-forged');
  await expect(forged).toContainText('No agreement');
  await expect(forged).toContainText('expired');
  await box.getByRole('button', { name: 'Score 240 made-up deals', exact: true }).click();
  await expect(box.getByTestId('outside-agent-score')).toContainText('Mandates kept');
  expect(app.errors).toEqual([]);
});
