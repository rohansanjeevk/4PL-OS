// The time machine (#1379): the top bar opens every screen as it stood at an earlier moment, a bar says so with one
// button back to now, nothing can be written there, and a shipment shows what was known then beside what is known now.
import { test, expect } from './fixtures';

test('an earlier day: every screen as it stood, read only, and back to now', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  const active = main.getByText('Active shipments', { exact: true });
  await expect(active).toBeVisible({ timeout: 30_000 });

  // a moment before anything was recorded (the sample backdates its shipments by days, never by months): the past
  // view has none of them, and says so across the top
  const control = page.getByRole('button', { name: /^Earlier day/ });
  await control.click();
  const panel = page.getByRole('dialog', { name: 'Open an earlier day' });
  await expect(panel).toContainText('Nothing can be changed there');
  const longAgo = await page.evaluate(() => {
    const d = new Date(Date.now() - 120 * 864e5);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  });
  await panel.getByLabel('Day and time').fill(longAgo);
  await panel.getByRole('button', { name: 'Open that moment' }).click();
  const bar = page.getByRole('status', { name: 'Looking at an earlier day' });
  await expect(bar).toContainText('every screen shows what had been recorded by then');
  await expect(bar).toContainText('Sandbox: the figures are simulated.');
  await page.keyboard.press('Escape');
  await expect(main).toContainText('No shipments in the network yet');
  // read only: the button that would write is not offered in the past
  await expect(main.getByRole('button', { name: 'Generate 100 simulated shipments' })).toHaveCount(0);

  // the next event steps forward to the first moment anything was recorded
  const before = await bar.locator('b').innerText();
  await bar.getByRole('button', { name: 'Next event' }).click();
  await expect(bar.locator('b')).not.toHaveText(before);

  // back to now: everything is there again and nothing was added in the past
  await bar.getByRole('button', { name: 'Back to now' }).click();
  await expect(bar).toHaveCount(0);
  await expect(active).toBeVisible();
  await expect(page.getByRole('button', { name: 'Earlier day' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
