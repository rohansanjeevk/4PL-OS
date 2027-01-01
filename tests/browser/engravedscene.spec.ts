// Engraved Ledger's scene on the Tower (#1506): it opens the Tower in that look, holds the shipments of the river, works by
// keyboard, and gives way to the chart for whoever chooses it. Current has no scene.
import { test, expect, loadDemo } from './fixtures';

test('the scene opens the Tower, by pointer and by keyboard, and the chart is remembered', async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await loadDemo(app);
  await page.evaluate(() => { location.hash = 'tower'; });
  const scene = page.getByTestId('engraved-tower');
  await expect(page.getByTestId('arrivals-river')).toBeVisible();
  await expect(scene).toHaveCount(0); // Current

  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Engraved Ledger', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(scene).toBeVisible();
  await expect(scene).toContainText('Simulated: sandbox data');
  await expect(scene).toContainText('One line is one shipment');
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

test('on a phone a press on a pile chooses its day', async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl.look', 'engraved'));
  await loadDemo(app);
  await page.evaluate(() => { location.hash = 'tower'; });
  await page.setViewportSize({ width: 390, height: 844 });
  const scene = page.getByTestId('engraved-tower');
  const floating = scene.locator('[data-box]').first();
  await expect(floating).toBeVisible();
  const box = (await scene.locator('[data-box]').evaluateAll((all) => all.map((b) => b.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height })))).sort((a, b) => b.h - a.h)[0];
  // they share the space, so 25 open exceptions make each about 6.7 px; a fine line's box is 4 (#879)
  expect(box.h, 'a line cut deep is at least 5 px high').toBeGreaterThanOrEqual(5);
  await floating.locator('rect').click(); // the swell: the way in to it belongs to the days it crosses
  await expect(scene.getByRole('group', { name: /^Days due/ }).locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.locator('main')).toBeVisible();
});

for (const how of ['fails', 'never comes'] as const)
  test(`the Tower shows the chart when the scene's file ${how}`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await page.addInitScript(() => localStorage.setItem('fourpl.look', 'engraved'));
    let asked = 0;
    await page.route(/\/EngravedTower\.[^/]*\.js/, (route) => {
      asked++;
      return how === 'fails' ? route.abort() : undefined;
    });
    await loadDemo(app);
    await page.evaluate(() => { location.hash = 'tower'; });
    await expect(page.getByTestId('arrivals-river')).toBeVisible({ timeout: 10_000 });
    expect(asked, 'the file was asked for').toBeGreaterThan(0);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    await expect(page.getByTestId('deliveries-due').locator('tbody tr').first()).toBeVisible();
  });
