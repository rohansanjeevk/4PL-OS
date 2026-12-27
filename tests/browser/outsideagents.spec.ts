// Outside agents (#1389, #1468): in the sandbox, a fair practice deal on an
// open spot offer lands as a simulated spot bid a person can award, and the
// forged deal is refused. Nothing leaves the page.
import { test, expect, loadDemo } from './fixtures';

test('outside agents practice deal closes fair and refuses forged', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);

  // Plan a load in Orders first (the demo has no uncovered leg), then open a
  // practice spot offer on it, so the agreement has somewhere to land.
  await page.evaluate(() => (location.hash = 'orders'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'New order' }).first().click();
  const form = page.getByRole('dialog', { name: 'New order' });
  await form.getByPlaceholder('PO-KES-123456').fill('PO-KES-9001468');
  await form.locator('select').nth(0).selectOption('KES');
  await form.locator('select').nth(1).selectOption('BHW');
  await form.locator('select').nth(2).selectOption('GGN');
  await form.getByLabel('Ready (origin local time)').fill('2027-01-04T09:00');
  await form.getByLabel('Required by (date)').fill('2027-01-08');
  await form.getByRole('button', { name: 'Create order' }).click();
  await expect(form).toHaveCount(0, { timeout: 30_000 });
  await main.getByLabel('Select PO-KES-9001468').check();
  await main.getByRole('button', { name: 'Plan load', exact: true }).click();
  const plan = page.getByRole('dialog', { name: /^Plan a load/ });
  await plan.getByLabel(/Autopilot/).uncheck();
  await plan.getByLabel(/Simulated carriers/).uncheck();
  await plan.getByRole('button', { name: 'Plan load', exact: true }).click();
  await expect(plan).toHaveCount(0, { timeout: 30_000 });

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
