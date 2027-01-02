// Morning round (#1470): at 390px the acting controls on Exceptions, My work, Ops, Shipments, the shipment
// drawer (record a delivery with its proof) and Client billing (whether an order has been billed, and what is
// holding it) are at least 44px high, in light and dark, the billing and milestone tables are cards rather
// than a sideways scroll, and the page itself does not scroll sideways. Desk widths are unchanged.
import { test, expect, loadDemo } from './fixtures';

const smallControls = (page: import('@playwright/test').Page, root: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(`${sel} button, ${sel} select, ${sel} input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="hidden"])`)]
        .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height > 0)
        .map((e) => ({ label: e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 40), h: e.getBoundingClientRect().height }))
        .filter((e) => e.h < 43.5),
    root,
  );

test('morning round controls are thumb-sized on a phone', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const route of ['exceptions', 'mywork', 'ops', 'shipments'] as const) {
      await app.open(route);
      expect(await smallControls(page, 'main'), `${scheme} ${route}: controls under 44px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }

    // job 4: record a delivery with its proof, in the shipment drawer
    await app.open('shipments');
    await page.locator('main tbody tr').first().click();
    const drawer = page.getByTestId('shipment-drawer');
    await expect(drawer).toBeVisible();
    expect(await smallControls(page, '[data-testid="shipment-drawer"]'), `${scheme} drawer: controls under 44px`).toEqual([]);
    for (const tab of ['Timeline', 'Documents', 'Pieces', /^Event log/] as const) {
      const h = await drawer.getByRole('button', { name: tab }).evaluate((e) => e.getBoundingClientRect().height);
      expect(h, `${scheme} drawer tab ${String(tab)} under 44px`).toBeGreaterThanOrEqual(43.5);
    }
    const milestone = drawer.locator('table.phone-cards tbody tr').first();
    await expect(milestone).toBeVisible();
    expect(await milestone.evaluate((e) => getComputedStyle(e).display)).toBe('block');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
    await expect(drawer).toBeHidden();

    // job 5: whether a client's order has been billed, and what is holding it
    await app.open('audit');
    const main = page.locator('main');
    await main.getByLabel('Tab', { exact: true }).selectOption('billing');
    const queue = main.getByRole('region', { name: 'Delivered, not yet billed' });
    await expect(queue).toBeVisible();
    expect(await smallControls(page, 'main nav[aria-label="Audit views"]'), `${scheme} audit tabs: controls under 44px`).toEqual([]);
    expect(await smallControls(page, '[data-testid="client-billing"]'), `${scheme} client billing: controls under 44px`).toEqual([]);
    const card = queue.locator('table.phone-cards tbody tr').first();
    await expect(card).toBeVisible();
    expect(await card.evaluate((e) => getComputedStyle(e).display)).toBe('block');
    const tabH = await main.getByLabel('Tab', { exact: true }).evaluate((e) => e.getBoundingClientRect().height);
    expect(tabH, `${scheme} audit tab select under 44px`).toBeGreaterThanOrEqual(43.5);
    // figures keep their column name on the card, and an empty figure takes no row
    const amount = card.locator('td[data-label="Amount (INR)"]');
    expect(await amount.evaluate((e) => getComputedStyle(e, '::before').content)).toContain('Amount (INR)');
    expect(await card.evaluate((e) => [...e.querySelectorAll('td:empty')].every((td) => getComputedStyle(td).display === 'none'))).toBe(true);
    expect(await queue.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await app.open('exceptions');
  const desk = await page.locator('main button').first().evaluate((e) => e.getBoundingClientRect().height);
  expect(desk).toBeLessThan(44);
  expect(app.errors).toEqual([]);
});
