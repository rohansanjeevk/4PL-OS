// The autopilot is held to the limits and the record for booking alone (#1209): at a zero limit it tenders nothing, the
// load says why, and a person can still send the tender.
import { test, expect, loadDemo } from './fixtures';

test('a load on autopilot waits for a person at a zero limit, and says so', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('orders');
  const main = page.locator('main');
  if (!(await main.getByRole('checkbox').count())) await main.getByRole('button', { name: /sample orders/i }).first().click();
  await main.locator('tbody input[type=checkbox]').first().check();
  await main.getByRole('button', { name: /^Plan load/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Autopilot/).check();
  await dialog.getByRole('button', { name: 'Plan with autopilot' }).click();
  const note = page.getByRole('note', { name: 'Autopilot' });
  await expect(note).toContainText('No limit for booking alone is set');
  await page.waitForTimeout(5000); // longer than the tick that used to send the first tenders
  await expect(note).toContainText('send the tender below');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/autopilot.png` });
  expect(app.errors).toEqual([]);
});
