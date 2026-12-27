// The place map (#1441): the pin's name is not drawn over a town's or a site's own name, at any width and as the map zooms.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

for (const width of [1440, 390])
  test(`a place named after its town shows the name once, at ${width} px`, async ({ app, page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await app.open('network');
    const main = page.locator('main');
    if (width === 390) await page.getByLabel('Tab', { exact: true }).first().selectOption({ label: 'Master data' });
    else await main.getByRole('button', { name: /^Master data/ }).click();
    await main.getByRole('button', { name: /^Places \(/ }).click();
    await main.getByPlaceholder('Type to find the place').fill('Nashik');
    await main.getByRole('option', { name: /Nashik/ }).first().getByRole('button').click();
    const map = main.getByTestId('place-map');
    await expect(map).toHaveAttribute('data-roads', 'drawn', { timeout: 60_000 });
    const pin = map.locator('[data-role="pin-label"]');
    await expect(pin).toHaveText('Nashik');
    const labels = map.getByTestId('map-labels').locator(':scope > div');
    const clear = async () => {
      const p = (await pin.boundingBox())!;
      const under = await labels.evaluateAll((els, q) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < q.x + q.width && q.x < r.right && r.top < q.y + q.height && q.y < r.bottom; }).map((e) => e.textContent), p);
      expect(under, 'labels under the pin’s name').toEqual([]);
      await expect(labels.filter({ hasText: /^\W*Nashik$/ })).toHaveCount(0);
    };
    await page.waitForTimeout(1_000);
    await expect(labels.first()).toBeVisible();
    await clear();
    await map.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    if (process.env.SHOTS)
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${process.env.SHOTS}/${width}-${colorScheme}.png` });
      }
    for (let i = 0; i < 3; i++) {
      await map.getByRole('button', { name: 'Zoom in' }).click();
      await page.waitForTimeout(900);
      await clear();
    }
    expect(app.errors).toEqual([]);
  });
