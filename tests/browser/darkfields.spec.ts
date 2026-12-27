// What is typed or chosen can be read in dark mode (#1433): on the two screens whose fields were white with near-white text.
import { test, expect, loadDemo } from './fixtures';

test('fields can be read in dark mode', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.emulateMedia({ colorScheme: 'dark' });
  await loadDemo(app);
  await app.open('analytics');
  const main = page.locator('main');
  /** the lowest contrast between a field's text and its own background, and how many fields were read */
  const read = () =>
    main.locator('select, input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea').evaluateAll((els) => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const lum = (colour: string) => {
        c.clearRect(0, 0, 1, 1);
        c.fillStyle = colour;
        c.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data;
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return { a, l: 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) };
      };
      return els
        .filter((e) => e.checkVisibility())
        .map((e) => {
          const s = getComputedStyle(e);
          const [x, y] = [lum(s.color), lum(s.backgroundColor)];
          return { name: e.getAttribute('aria-label') ?? e.tagName, ratio: y.a < 255 ? 99 : (Math.max(x.l, y.l) + 0.05) / (Math.min(x.l, y.l) + 0.05) };
        });
    });
  for (const [tab, name] of [['Carriers', 'Quarter'], ['Emissions', 'Financial year']] as const) {
    await main.getByRole('button', { name: tab, exact: true }).first().click();
    const field = main.getByLabel(name, { exact: true }).first();
    await field.scrollIntoViewIfNeeded();
    const all = await read();
    expect(all.map((f) => f.name)).toContain(name);
    expect(all.filter((f) => f.ratio < 4.5)).toEqual([]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fields-${tab}-dark.png` });
  }
});
