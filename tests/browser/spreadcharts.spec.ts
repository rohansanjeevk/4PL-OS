// Charts that show the spread (#1077): on the dashboard a day, a lane and a stretch of dots narrow each other and hand
// the same shipments on; the keyboard reads and opens a dot; the tables hold the same facts; Explore has it as a second view.
import { test, expect, loadDemo } from './fixtures';

test('the spread behind a figure, picked and linked', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '60 days' }).click();
  const panel = main.locator('[data-spread]');
  await expect(panel.getByRole('heading', { level: 2 })).toContainText(/Half of the \d+ shipments fall between/);
  await expect(panel).toContainText('Practice data');
  const total = Number(/(\d+) shipments/.exec(await panel.getByRole('heading', { level: 2 }).innerText())![1]);

  // a lane, then a day within it
  const lanes = panel.locator('button[aria-pressed]').filter({ hasText: '→' });
  const said = Number(/(\d+) shipments?/.exec(await lanes.first().innerText())![1]);
  await lanes.first().click();
  const bar = panel.locator('[aria-live=polite]').first();
  await expect(bar).toContainText(`${said} shipment`);
  expect(said).toBeLessThan(total);
  await bar.getByRole('button', { name: 'Clear' }).click();
  await expect(bar).toContainText('Pick a day');

  // a day, by keyboard
  const days = panel.getByRole('group', { name: /by day/ });
  await days.locator('button[tabindex="0"]').focus();
  await page.keyboard.press('Home');
  await expect(days.locator('button').first()).toBeFocused();
  const withSome = days.locator('button[aria-disabled=false]').first();
  const n = Number(/(\d+) shipment/.exec((await withSome.getAttribute('aria-label'))!)![1]);
  await withSome.click();
  await expect(bar).toContainText(`${n} shipment`);
  await bar.getByRole('button', { name: 'Clear' }).click();

  // drag across the dots
  const plot = panel.getByRole('application');
  const box = (await plot.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.6, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.99, box.y + 60, { steps: 4 });
  await page.mouse.up();
  await expect(bar).toContainText(/from /);
  await plot.focus();
  await page.keyboard.press('Escape');
  await expect(bar).toContainText('Pick a day');

  // the tables hold every shipment
  await panel.getByText('Show the spread as tables').click();
  await expect(panel.locator('table').nth(2).locator('tbody tr')).toHaveCount(Math.min(300, total));

  // Explore: the same charts as a second view of its measure
  await main.getByRole('button', { name: 'Explore', exact: true }).click();
  await main.getByRole('button', { name: 'Every shipment' }).click();
  await main.getByLabel('Measure charted').selectOption('delay');
  await expect(panel.getByRole('heading', { name: /Median delivery against plan by day/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});
