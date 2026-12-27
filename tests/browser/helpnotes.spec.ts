// The "?" beside a figure (#1430): its note can be read whole, on a phone and on a laptop, wherever the "?" sits.
// NOTES=all opens up to twelve "?" on every tab of Analytics, Freight audit and Orders instead of the few below.
import { test, expect, loadDemo } from './fixtures';

/** How many px of an open note are cut off sideways by the window or by anything it sits in. */
const cut = () => {
  const n = document.querySelector('main [role=note].absolute')!;
  const r = n.getBoundingClientRect();
  let lo = 0;
  let hi = innerWidth;
  for (let e = n.parentElement; e; e = e.parentElement) {
    if (getComputedStyle(e).overflowX === 'visible') continue;
    const b = e.getBoundingClientRect();
    lo = Math.max(lo, b.left);
    hi = Math.min(hi, b.right);
  }
  return { px: Math.round(Math.max(0, lo - r.left) + Math.max(0, r.right - hi)), width: Math.round(r.width) };
};

for (const width of [390, 1440])
  test(`every note is inside its area at ${width} px`, async ({ app }) => {
    test.setTimeout(process.env.NOTES ? 900_000 : 180_000);
    const { page } = app;
    await loadDemo(app);
    await page.setViewportSize({ width: 390, height: 844 });
    const main = page.locator('main');
    const bad: string[] = [];
    let seen = 0;
    for (const [route, few] of [['analytics', ['dash', 'carriers', 'spend', 'co2']], ['audit', ['invoices', 'dnd']], ['orders', ['stock']]] as const) {
      await page.setViewportSize({ width: 390, height: 844 }); // the tabs are one list on a phone
      await app.open(route);
      const pick = main.getByLabel('Tab', { exact: true }).first();
      const tabs = process.env.NOTES ? await pick.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value)) : few;
      for (const t of tabs) {
        await page.setViewportSize({ width: 390, height: 844 });
        await pick.selectOption(t);
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(700);
        if (process.env.NOTES) console.log(`${route}/${t} at ${seen}`);
        const marks = main.getByRole('button', { name: /^How is .* calculated\?$/ });
        for (let i = 0; i < Math.min(12, await marks.count()); i++) {
          if (!(await marks.nth(i).isVisible())) continue;
          await marks.nth(i).evaluate((b) => (b as HTMLElement).click());
          const c = await page.evaluate(cut);
          seen++;
          if (c.px > 1 || c.width < 180) bad.push(`${route}/${t} ${await marks.nth(i).getAttribute('aria-label')}: ${c.px} px cut, ${c.width} wide`);
          if (process.env.SHOTS && i === 0) await page.screenshot({ path: `${process.env.SHOTS}/${route}-${t}-${width}.png` });
          await page.keyboard.press('Escape');
          await expect(main.locator('[role=note].absolute')).toHaveCount(0);
        }
      }
    }
    console.log(`${width} px: ${seen} notes opened, ${bad.length} cut`);
    expect(seen).toBeGreaterThan(5);
    expect(bad).toEqual([]);
  });
