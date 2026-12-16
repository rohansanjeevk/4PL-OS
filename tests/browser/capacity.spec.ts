// Capacity limits in the ops room: a plan lists the resources its moves draw on, with what is available
// and used, and capacity can be changed and the room convened again with it.
import { test, expect, loadDemo } from './fixtures';

test('ops room plan shows capacity and reconvenes with a change', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'ops'));
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  const cap = main.locator('section[aria-label="Capacity"]');
  await expect(cap).toBeVisible({ timeout: 90_000 });
  await expect(cap).toContainText(/Broker fast-track filings|Terminal priority moves|Team-driver crews/);
  await expect(cap).toContainText('assumed');
  await expect(main.locator('section[aria-label="How the moves were chosen"]')).toContainText(/Best set (within the limits|found in the time allowed)/);
  const input = cap.getByRole('textbox').first();
  await input.fill('0');
  await cap.getByRole('button', { name: 'Convene again with this capacity' }).click();
  await expect(cap.locator('tbody tr').first()).toContainText('entered', { timeout: 90_000 });
  await expect(cap.locator('tbody tr').first().locator('td').nth(2)).toHaveText('0');
  expect(app.errors).toEqual([]);
});
