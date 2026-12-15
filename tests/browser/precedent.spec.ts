// Beside an exception, "what worked last time": with no history it says there is too little to go on; in
// the sandbox, practice history can be filled in, and then suggestions cite the cases they rest on.
import { test, expect } from './fixtures';

test('what worked last time, from too few cases to cited suggestions', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => (location.hash = 'exceptions'));
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="What worked last time"]');
  await expect(panel).toBeVisible();
  const fill = panel.getByRole('button', { name: 'Fill in practice history' });
  if (await fill.count()) {
    await expect(panel).toContainText('Too few similar cases');
    await fill.click();
  }
  await expect(panel).toContainText('closed exceptions of this kind on other shipments', { timeout: 30_000 });
  await expect(panel).toContainText('practice history');
  const first = panel.locator('tbody tr[aria-expanded]').first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(panel).toContainText('The cases this rests on');
  await expect(panel).toContainText(/delivered (on time|late)|not yet delivered/);
  expect(app.errors).toEqual([]);
});
