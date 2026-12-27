// A lesson's answers on a phone (#1434): the longest wraps inside its button, and the button stays on the screen.
import { test, expect } from './fixtures';

const RIGHT = 'The remaining clients lose money between them, giving back part of what the first six earned';

for (const width of [390, 1440])
  test(`a long answer can be read whole at ${width} px`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await page.setViewportSize({ width, height: 844 });
    await app.open('academy');
    const bar = page.getByRole('region', { name: 'Lesson' });
    await page.locator('main').getByRole('listitem', { name: 'Lesson: Read the whale curve and test a minimum order' }).getByRole('button', { name: /^Start/ }).click();
    await bar.getByRole('button', { name: /^Start (the lesson|again)$/ }).click();
    await expect(bar.getByTestId('lesson-step')).toBeVisible({ timeout: 20_000 });
    await page.evaluate(() => (location.hash = 'analytics')); // the first step: open the screen
    const answers = bar.getByRole('group', { name: 'Choose an answer' });
    await expect(answers).toBeVisible({ timeout: 20_000 });
    for (const b of await answers.getByRole('button').all()) {
      // where the words themselves are, not only the box
      const r = await b.evaluate((e) => {
        const t = document.createRange();
        t.selectNodeContents(e);
        const w = t.getBoundingClientRect();
        const b = e.getBoundingClientRect();
        return { right: b.right, out: Math.max(w.right - b.right, b.left - w.left, w.bottom - b.bottom, b.top - w.top) };
      });
      expect(r.right, await b.innerText()).toBeLessThanOrEqual(width);
      expect(r.out, await b.innerText()).toBeLessThanOrEqual(0);
    }
    for (const colorScheme of process.env.SHOTS ? (['light', 'dark'] as const) : []) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: `${process.env.SHOTS}/answers-${width}-${colorScheme}.png` });
    }
    await answers.getByRole('button', { name: RIGHT }).click();
    await expect(bar.getByTestId('lesson-step')).not.toContainText('Step 2 ');
  });
