// Capacity limits in the ops room: a plan lists the resources its moves draw on, with what is available
// and used, and capacity can be changed and the room convened again with it. Only the changed figure counts as
// entered, and the assumed figures can be had back (#344).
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
  await expect(main.locator('section[aria-label="How the moves were chosen"]')).not.toContainText(/\d\.\d+ ms/); // a whole number of milliseconds (#1575)
  const input = cap.getByRole('textbox').first();
  const label = (await input.getAttribute('aria-label'))!;
  await input.fill('0');
  await cap.getByRole('button', { name: 'Convene again with this capacity' }).click();
  // only the figure that was changed counts as entered (#344); the rest stay assumed
  const row = cap.locator('tbody tr').filter({ has: page.getByRole('textbox', { name: label, exact: true }) });
  await expect(row).toContainText('entered', { timeout: 90_000 });
  await expect(row.locator('td').nth(2)).toHaveText('0');
  await expect(cap.locator('tbody tr').filter({ hasText: 'entered' })).toHaveCount(1);
  // and the assumed figures can be had back
  await cap.getByRole('button', { name: 'Back to assumed capacity' }).click();
  await expect(cap.locator('tbody tr').filter({ hasText: 'entered' })).toHaveCount(0, { timeout: 90_000 });
  await expect(cap.getByRole('button', { name: 'Back to assumed capacity' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
