// The "More" menu of an app's tabs opens over the screen, whole, at every width (#2169)
import { test, expect } from './fixtures';

for (const size of [{ width: 1040, height: 700 }, { width: 800, height: 600 }, { width: 1440, height: 900 }, { width: 1512, height: 676 }])
  test(`More is seen and pressed at ${size.width} by ${size.height} px`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize(size);
    await app.open();
    await page.getByRole('button', { name: 'Choose a path' }).click();
    await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Finance/ }).click();
    await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: /^Analytics/ }).click();
    await page.locator('main').getByRole('button', { name: /^More \(\d+\)/ }).click();
    const menu = page.getByRole('menu', { name: 'More tabs' });
    await expect(menu).toBeVisible();
    // what is really on top at each entry, not only what the page holds: a strip that cuts the menu off passes toBeVisible
    const items = menu.getByRole('menuitem');
    const n = await items.count();
    expect(n).toBeGreaterThan(8);
    const onTop = (e: Element) => {
      const r = e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    };
    // at once, before anything is scrolled
    const seen = await items.evaluateAll((es) => es.filter((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }).length);
    expect(seen).toBeGreaterThanOrEqual(8);
    if (size.width >= 1280) expect(seen).toBe(n); // room for all of it
    // and the last one after scrolling the menu
    await items.last().evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
    expect(await items.last().evaluate(onTop)).toBe(true);
    {
      const b = (await menu.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(size.width);
      expect(b.y + b.height).toBeLessThanOrEqual(size.height);
      expect(b.height).toBeGreaterThan(200); // not a sliver
    }
    const name = (await items.last().innerText()).trim();
    await items.last().click();
    await expect(menu).toHaveCount(0);
    await expect(page.locator('main').getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name, exact: true })).toBeVisible();
    expect(app.errors).toEqual([]);
  });
