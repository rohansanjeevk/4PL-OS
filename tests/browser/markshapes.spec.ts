// Red and amber marks differ in shape, not only in colour (#1537): on "What to work first", the control room's flat map and live
// flows by status, on the GPU and on the 2D canvas. The legend shows the same shapes, and what the pointer meets is the same size.
// Drawn maps are read from their pixels.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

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

/** The solid spots of one colour in a picture: how wide each is near its top and near its foot. A triangle is far wider below. */
async function spots(page: Page, l: Locator, colour: string) {
  const png = (await l.screenshot()).toString('base64');
  return page.evaluate(
    async ([b64, css]) => {
      const img = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
      const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      g.drawImage(img, 0, 0);
      const { data, width, height } = g.getImageData(0, 0, img.width, img.height);
      const want = css.match(/\d+/g)!.map(Number);
      const is = (i: number) => [0, 1, 2].every((k) => Math.abs(data[i * 4 + k] - want[k]) <= 26);
      const seen = new Uint8Array(width * height);
      const out: { w: number; h: number; top: number; foot: number }[] = [];
      for (let s = 0; s < seen.length; s++) {
        if (seen[s] || !is(s)) continue;
        const rows = new Map<number, [number, number]>();
        const todo = [s];
        seen[s] = 1;
        while (todo.length) {
          const i = todo.pop()!;
          const [x, y] = [i % width, Math.floor(i / width)];
          const r = rows.get(y);
          rows.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x)] : [x, x]);
          for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (j >= 0 && j < seen.length && !seen[j] && is(j)) ((seen[j] = 1), todo.push(j));
        }
        const ys = [...rows.keys()].sort((a, b) => a - b);
        const wide = (y: number) => rows.get(y)![1] - rows.get(y)![0] + 1;
        const h = ys.length;
        const w = Math.max(...ys.map(wide));
        // one mark, not a trail or several run together
        if (h < 5 || h > 16 || w < 5 || w > 18) continue;
        out.push({ w, h, top: wide(ys[1]), foot: wide(ys[h - 2]) });
      }
      return out;
    },
    [png, colour] as const,
  );
}
const triangles = (s: { top: number; foot: number }[]) => s.filter((q) => q.foot >= q.top + 4).length;
/** Most of them are not: a circle half under another mark can be left with a narrow top. */
const mostlyRound = (s: { top: number; foot: number }[]) => s.length > 0 && triangles(s) <= s.length / 4;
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
  // the pointer meets a mark within the same distance of its middle, whatever its shape, up, down and to the side
  const plot = field.locator('svg[tabindex="0"]');
  const box = (await plot.boundingBox())!;
  const at = await field.locator('[data-mark]').evaluateAll((els) => els.map((e) => { const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec((e as SVGElement).style.transform)!; return { id: e.getAttribute('data-mark')!, sev: e.getAttribute('data-severity')!, x: Number(m[1]), y: Number(m[2]) }; }));
  let tried = 0;
  for (const sev of ['high', 'medium']) {
    const alone = at.find((q) => q.sev === sev && at.every((o) => o.id === q.id || Math.hypot(o.x - q.x, o.y - q.y) > 24));
    if (!alone) continue;
    tried++;
    for (const [dx, dy] of [[0, -9], [0, 9], [9, 0], [-9, 0]]) {
      await page.mouse.move(box.x + alone.x + 40, box.y + 2);
      await page.mouse.move(box.x + alone.x + dx, box.y + alone.y + dy);
      await expect(plot, `${sev} under the pointer at ${dx}, ${dy}`).toHaveClass(/cursor-pointer/);
    }
    await page.mouse.move(box.x + alone.x, box.y + alone.y - 13);
    await expect(plot, `${sev} not under it farther off`).not.toHaveClass(/cursor-pointer/);
  }
  expect(tried, 'a high and a medium mark standing alone').toBe(2);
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
