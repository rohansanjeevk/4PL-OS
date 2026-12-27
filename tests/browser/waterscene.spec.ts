// The Waterline's scene on the Tower (#1506): it opens the Tower in that look, holds the shipments of the river, works by
// keyboard, and gives way to the chart for whoever chooses it. Current has no scene.
import { test, expect, loadDemo } from './fixtures';

test('the scene opens the Tower, by pointer and by keyboard, and the chart is remembered', async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await loadDemo(app);
  await page.evaluate(() => { location.hash = 'tower'; });
  const scene = page.getByTestId('water-tower');
  await expect(page.getByTestId('arrivals-river')).toBeVisible();
  await expect(scene).toHaveCount(0); // Current

  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'The Waterline', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(scene).toBeVisible();
  await expect(scene).toContainText('Simulated: sandbox data');
  await expect(scene).toContainText('One box is one shipment');
  const boxes = scene.locator('[data-box]');
  await expect(page.getByTestId('deliveries-due')).toContainText(` · ${await boxes.count()}`);

  // one stop for Tab, arrows between the boxes, Enter opens
  await expect(scene.locator('[data-box][tabindex="0"]')).toHaveCount(1);
  await scene.locator('[data-box][tabindex="0"]').focus();
  await page.keyboard.press('ArrowRight');
  const at = page.locator('[data-box]:focus');
  await expect(at).toHaveCount(1);
  const ref = (await at.getAttribute('aria-label'))!.split(',')[0];
  await page.keyboard.press('Enter');
  await expect(page.locator('aside').getByText(ref).first()).toBeVisible();
  await page.keyboard.press('Escape');

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  await scene.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.getByTestId('arrivals-river')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('arrivals-river')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('group', { name: 'Picture' }).getByRole('button', { name: 'Scene', exact: true }).click();
  await expect(scene).toBeVisible();
  expect(app.errors).toEqual([]);
});
