// Red and amber marks differ in shape, not only in colour (#1537): on "What to work first", the control room's flat map and live
// flows by status, on the GPU and on the 2D canvas. The legend shows the same shapes, and what the pointer meets is the same size.
// Drawn maps are read from their pixels.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';
import { mostlyRound, spots, triangles } from './_spots';

test.use(WITH_3D);

const shots = process.env.SHOTS;
/** Light, dark, and as red-blind sight has it. */
async function shoot(page: Page, name: string) {
  if (!shots) return;
  const cdp = await page.context().newCDPSession(page);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${shots}/${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(700);
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'protanopia' });
  await page.screenshot({ path: `${shots}/${name}-red-blind.png` });
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
}

const inLegend = (legend: Locator, words: string | RegExp) => legend.locator('span').filter({ hasText: words }).last().locator('svg');
const fillOf = (l: Locator) => l.locator('circle, path').evaluate((e) => getComputedStyle(e).fill);

test('what to work first: each severity has its own shape, and marks are as easy to hit', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  const field = page.getByRole('region', { name: 'Triage field' });
  const mark = (sev: string) => field.locator(`[data-mark][data-severity="${sev}"]`);
  await expect(mark('high').first()).toBeVisible({ timeout: 30_000 });
  await expect(mark('medium').first()).toBeVisible();
  const shapes = { critical: 'diamond', high: 'triangle', medium: 'circle', low: 'circle' };
  for (const [sev, shape] of Object.entries(shapes)) {
    expect(await mark(sev).locator('[data-shape]').evaluateAll((els, s) => els.every((e) => e.getAttribute('data-shape') === s), shape), `${sev} is a ${shape}`).toBe(true);
    await expect(inLegend(field, new RegExp(`^ ?${sev}$`, 'i')).locator('[data-shape]')).toHaveAttribute('data-shape', shape);
  }
  await shoot(page, 'work-first');
  // Test unobstructed rays at both shapes. Demo marks can be close together: requiring an entirely
  // isolated mark makes the test depend on the day’s simulated layout, even when hit testing works.
  const plot = field.locator('svg[tabindex="0"]');
  const box = (await plot.boundingBox())!;
  const at = await field.locator('[data-mark]').evaluateAll((els) => els.map((e) => { const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec((e as SVGElement).style.transform)!; return { id: e.getAttribute('data-mark')!, sev: e.getAttribute('data-severity')!, x: Number(m[1]), y: Number(m[2]) }; }));
  const rays = [[0, -1], [0, 1], [1, 0], [-1, 0], [Math.SQRT1_2, Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, -Math.SQRT1_2]];
  for (const sev of ['high', 'medium']) {
    const candidates = at.filter((q) => q.sev === sev).flatMap((q) => rays.map(([dx, dy]) => ({ q, dx, dy }))).filter(({ q, dx, dy }) => {
      const x = q.x + dx * 13, y = q.y + dy * 13;
      return x > 1 && x < box.width - 1 && y > 1 && y < box.height - 1 && at.every((o) => o.id === q.id || (Math.hypot(o.x - x, o.y - y) > 12 && Math.hypot(o.x - q.x - dx * 9, o.y - q.y - dy * 9) > 10));
    });
    expect(candidates.length, `${sev} has an unobstructed direction`).toBeGreaterThan(0);
    const { q, dx, dy } = candidates[0];
    await page.mouse.move(box.x + q.x + dx * 13, box.y + q.y + dy * 13);
    await expect(plot, `${sev} outside its hit area`).not.toHaveClass(/cursor-pointer/);
    await page.mouse.move(box.x + q.x + dx * 9, box.y + q.y + dy * 9);
    await expect(plot, `${sev} inside its hit area`).toHaveClass(/cursor-pointer/);
  }
  expect(app.errors).toEqual([]);
});

test('the control room’s flat map: late is a triangle, at risk a circle, and the legend says so', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (localStorage.setItem('4pl.drawing', '2d'), (location.hash = 'tower')));
  await page.getByRole('button', { name: 'Open the control room' }).click();
  const room = page.getByTestId('control-room');
  const legend = room.getByTestId('cr-legend');
  await expect(legend).toContainText('Flat map (2D)', { timeout: 30_000 });
  await expect(inLegend(legend, /running late/)).toHaveAttribute('data-shape', 'triangle');
  await expect(inLegend(legend, /at risk/)).toHaveAttribute('data-shape', 'circle');
  await page.waitForTimeout(800);
  const map = room.getByTestId('cr-flat-map');
  const [late, risk] = [await fillOf(inLegend(legend, /running late/)), await fillOf(inLegend(legend, /at risk/))];
  expect(triangles(await spots(page, map, late)), 'late marks drawn as triangles').toBeGreaterThan(0);
  const round = await spots(page, map, risk);
  expect(mostlyRound(round), `at risk marks are not: ${JSON.stringify(round)}`).toBe(true);
  await shoot(page, 'control-room');
  expect(app.errors).toEqual([]);
});

test.describe('live flows', () => {
  for (const gpu of [true, false])
    test(`live flows by status: late is a triangle, ${gpu ? 'on the GPU' : 'on the 2D canvas'}`, async ({ app, page }) => {
      test.setTimeout(240_000);
      if (!gpu) await page.addInitScript(() => localStorage.setItem('fourpl.flowsGpu', 'none'));
      await loadDemo(app);
      await app.open('network');
      await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
      await page.getByTestId('lanemap-flows').check();
      const flows = page.getByTestId('lanemap-flowlayer');
      await expect(flows).toBeVisible({ timeout: 60_000 });
      await expect(flows).toHaveAttribute('data-drawn', gpu ? /^webg/ : 'canvas', { timeout: 60_000 });
      await page.getByTestId('lanemap-flowlayer-now').click();
      const map = page.getByTestId('lane-map');
      const box = map.locator('xpath=..');
      const late = () => inLegend(flows, /^ ?Late$/);
      // coloured by mode, every mark is a circle
      await page.waitForTimeout(1_000);
      await page.getByTestId('lanemap-flowlayer-colour').selectOption('status');
      await expect(late()).toHaveAttribute('data-shape', 'triangle');
      await expect(inLegend(flows, /^ ?Touched by a radar incident$/)).toHaveAttribute('data-shape', 'circle');
      const [red, amber] = [await fillOf(late()), await fillOf(inLegend(flows, /^ ?Touched by a radar incident$/))];
      await expect.poll(async () => triangles(await spots(page, box, red)), { timeout: 60_000, message: 'late marks drawn as triangles' }).toBeGreaterThan(0);
      const round = await spots(page, box, amber);
      expect(mostlyRound(round), `touched marks are not: ${JSON.stringify(round)}`).toBe(true);
      await shoot(page, gpu ? 'flows-gpu' : 'flows-canvas');
      expect(app.errors).toEqual([]);
    });
});
