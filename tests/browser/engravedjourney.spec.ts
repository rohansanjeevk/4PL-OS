// Engraved Ledger's shipment scene (#1506): it stands above the journey chart in that look only, says the same arrivals, and
// a file that does not come leaves the shipment as it is in Current.
import { test, expect, loadDemo } from './fixtures';

const openOne = async (page: import('@playwright/test').Page) => {
  await page.evaluate(() => { location.hash = 'shipments'; });
  await page.locator('main tbody tr').first().click();
  await expect(page.getByTestId('journey')).toBeVisible();
};

test('the scene and the chart under it show the same arrivals', async ({ app }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await loadDemo(app);
  await openOne(page);
  await expect(page.getByTestId('engraved-journey')).toHaveCount(0); // Current
  await page.keyboard.press('Escape');
  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Engraved Ledger', exact: true }).click();
  await page.keyboard.press('Escape');
  await openOne(page);
  const scene = page.getByTestId('engraved-journey');
  await expect(scene).toContainText('Simulated.');
  await expect(scene.locator('circle')).toHaveCount(await page.getByTestId('journey-dots').locator('circle').count());
  // the same words in both, from one function
  const chance = /chance of arriving late: ([^.]+)\./;
  const words = chance.exec(await page.getByTestId('journey-why').innerText())?.[1];
  expect(chance.exec(await scene.locator('p').innerText())?.[1]).toBe(words);
  expect(chance.exec((await scene.locator('svg').getAttribute('aria-label'))!)?.[1]).toBe(words);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(scene).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(app.errors).toEqual([]);
});

for (const how of ['fails', 'never comes'] as const)
  test(`a shipment opens without the scene when its file ${how}`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await page.addInitScript(() => localStorage.setItem('fourpl.look', 'engraved'));
    let asked = 0;
    await page.route(/\/EngravedJourney\.[^/]*\.js/, (route) => {
      asked++;
      return how === 'fails' ? route.abort() : undefined;
    });
    await loadDemo(app);
    await openOne(page);
    await expect(page.getByTestId('journey').locator('svg').first()).toBeVisible();
    expect(asked, 'the file was asked for').toBeGreaterThan(0);
    await expect(page.getByTestId('engraved-journey')).toHaveCount(0);
    await expect(page.locator('aside').getByRole('alert')).toHaveCount(0);
  });

for (const width of [1440, 390])
  test(`the page does not move when the scene arrives, at ${width} px`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await page.addInitScript(() => localStorage.setItem('fourpl.look', 'engraved'));
    let send = () => {};
    const held = new Promise<void>((r) => (send = r));
    await page.route(/\/EngravedJourney\.[^/]*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await loadDemo(app);
    await page.setViewportSize({ width, height: 900 });
    await openOne(page);
    const top = () => page.getByTestId('journey').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    await expect(page.getByTestId('journey-space')).toBeVisible();
    await page.waitForTimeout(400); // the drawer has slid in
    const before = await top();
    send();
    await expect(page.getByTestId('engraved-journey').locator('svg')).toBeVisible();
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  });
