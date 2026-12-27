// The triage field (#1080): open exceptions as marks; picking several narrows the list and acts on them together.
import { test, expect, loadDemo } from './fixtures';

test('exceptions: pick several in the field and acknowledge them together', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  const field = page.getByRole('region', { name: 'Triage field' });
  await expect(field.locator('[data-mark]').first()).toBeVisible({ timeout: 30_000 });
  const marks = await field.locator('[data-mark]').count();

  // the keyboard moves the shared selection
  const plot = field.locator('svg[tabindex="0"]');
  await plot.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  const tray = field.getByRole('region', { name: 'Picked exceptions' });
  await expect(tray).toContainText('1 picked');
  await page.keyboard.press('Escape');
  await expect(tray).toBeHidden();

  // a dragged box picks what is in it, and the list narrows to it
  await page.getByRole('button', { name: /^Not acknowledged/ }).click();
  await expect(field.locator('[data-mark]').first()).toBeVisible();
  const b = (await plot.boundingBox())!;
  await page.mouse.move(b.x + 60, b.y + 3);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 2, b.y + b.height - 2, { steps: 6 });
  await page.mouse.up();
  await expect(tray).toContainText(/\d+ picked, on \d+ shipments?/);
  const ack = tray.getByRole('button', { name: /^Acknowledge \d+$/ });
  await expect(ack).toBeVisible();
  await tray.getByRole('button', { name: 'Clear' }).click();
  await expect(tray).toBeHidden();

  // the same facts in rows, where one is picked and acknowledged
  await field.getByRole('button', { name: 'Show as a table' }).click();
  const rows = field.getByRole('table').getByRole('checkbox');
  expect(marks).toBeGreaterThan(3);
  const before = await rows.count();
  await rows.nth(0).check();
  await rows.nth(1).check();
  await expect(tray).toContainText('2 picked');
  await tray.getByRole('button', { name: 'Acknowledge 2' }).click();
  await expect.poll(() => rows.count()).toBeLessThan(before); // acknowledged ones leave this tab
  expect(app.errors).toEqual([]);
});
