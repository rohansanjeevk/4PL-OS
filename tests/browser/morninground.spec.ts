// Morning round (#1470): at 390px the acting controls on Exceptions, My work, Ops and Shipments are at least 44px high, in light and dark,
// and the page itself does not scroll sideways. Desk widths are unchanged by the phone-only rule.
import { test, expect, loadDemo } from './fixtures';

test('morning round controls are thumb-sized on a phone', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const route of ['exceptions', 'mywork', 'ops', 'shipments'] as const) {
    await app.open(route);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('main button, main select, main input:not([type="checkbox"]):not([type="radio"])')]
        .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height > 0)
        .map((e) => ({ label: e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 40), h: e.getBoundingClientRect().height }))
        .filter((e) => e.h < 43.5),
    );
    expect(small, `${scheme} ${route}: controls under 44px`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await app.open('exceptions');
  const desk = await page.locator('main button').first().evaluate((e) => e.getBoundingClientRect().height);
  expect(desk).toBeLessThan(44);
});
