// Red and amber marks differ in shape in the places #1537 left (#1556): Network's map in every look, its sketch, the radar's and
// the weather's lists, and the risk cascade. What the pointer meets on the map is the same circle as before.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D, movableClock } from './fixtures';
import { mostlyRound, spots, triangles } from './_spots';

test.use(WITH_3D);

const shots = process.env.SHOTS;
const LOOKS = [['The Waterline', 'waterline'], ['Engraved Ledger', 'engraved'], ['Long Shadow', 'shadow'], ['The Mix', 'mix'], ['Current', null]] as const;
const shot = async (page: Page, name: string) => void (shots && (await page.screenshot({ path: `${shots}/${name}.png` })));
async function redBlind(page: Page, name: string) {
  if (!shots) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'protanopia' });
  await shot(page, name);
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
}
async function look(page: Page, name: string, id: string | null) {
  await page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await page.getByRole('menu', { name: 'Look' }).getByRole('menuitemradio', { name, exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.look ?? null)).toBe(id);
  await page.keyboard.press('Escape');
}
/** In every look, light and dark, at both widths: `check` holds, and a picture is kept. Ends in Current, light, 1440 px. */
async function everywhere(page: Page, name: string, at: () => Locator, check: (where: string) => Promise<void>) {
  for (const [w, h] of [[390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const [title, id] of LOOKS) {
      await look(page, title, id);
      for (const scheme of ['dark', 'light'] as const) {
        const where = `${name}-${id ?? 'current'}-${scheme}-${w}`;
        await page.emulateMedia({ colorScheme: scheme });
        await at().evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(shots ? 700 : 300);
        await check(where);
        await shot(page, where);
      }
    }
  }
}
/** A typed-in red warning for Chennai port, from today, beside the practice one, which is orange. */
async function warnings(page: Page) {
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Add a practice warning' }).click();
  await main.getByRole('button', { name: 'Add a warning', exact: true }).click();
  const form = page.getByRole('form', { name: 'New weather warning' });
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await form.getByLabel('Region').fill('Chennai coast');
  await form.getByLabel('Level').selectOption('red');
  await form.getByLabel('Valid from').fill(day(0));
  await form.getByLabel('Valid to').fill(day(4));
  await form.getByLabel('Issued by').fill('Test bulletin');
  await form.getByLabel('Chennai port').check();
  await form.getByRole('button', { name: 'Save the warning' }).click();
  await expect(page.getByRole('list', { name: 'Weather warnings' }).getByText('(red) on Chennai coast')).toBeVisible();
}
/** The clip and colour of a dot. */
const dot = (e: Element) => ({ clip: getComputedStyle(e).clipPath, colour: getComputedStyle(e).backgroundColor });
const token = (page: Page, name: string) =>
  page.evaluate((n) => {
    const e = document.body.appendChild(document.createElement('i'));
    e.style.color = `var(${n})`;
    const c = getComputedStyle(e).color;
    e.remove();
    return c;
  }, name);

// the software that draws the map on the test machines is paid by the pixel: a small computer's window (#879)
for (const [size, width, height] of [['computer', 1120, 720], ['phone', 390, 844]] as const)
  test(`Network's map: an open exception is a triangle and late a circle, in ${size === 'computer' ? 'every look' : 'two looks'}, on a ${size}`, async ({ app, page }) => {
    test.setTimeout(420_000);
    await page.setViewportSize({ width, height });
    await loadDemo(app);
    await app.open('network');
    const map = page.getByTestId('live-map');
    await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    const state = page.getByRole('group', { name: 'State' });
    const only = async (name: RegExp, on: boolean) => {
      const b = state.getByRole('button', { name });
      if ((await b.getAttribute('aria-pressed')) !== String(on)) await b.click();
      await expect(b).toHaveAttribute('aria-pressed', String(on));
    };
    // in the demo every late shipment has an exception open: resolve those of three on the move, so some are only late
    await only(/^Late/, true);
    const rows = page.getByRole('complementary', { name: 'Shipments on the map' }).getByRole('list', { name: 'Shipments' }).getByRole('button').filter({ hasNotText: /Waiting|not reported/ });
    for (const n of [0, 1, 2]) {
      const at = rows.filter({ has: page.locator('i.bg-red') }).first();
      if (!(await at.count())) break;
      await at.click();
      await page.getByTestId('livemap-card').getByRole('button', { name: 'Open the shipment' }).click();
      const drawer = page.getByRole('complementary', { name: /^Shipment / });
      const open = drawer.getByRole('button', { name: 'Resolve…' });
      await expect(open.first(), `an exception to resolve on shipment ${n + 1}`).toBeVisible();
      for (let left = await open.count(); left > 0; left--) {
        await open.first().click();
        await drawer.getByRole('button', { name: 'Resolve', exact: true }).click();
        await expect(open).toHaveCount(left - 1);
      }
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await page.getByTestId('livemap-card').getByRole('button', { name: /Back to the list/ }).click();
    }
    await page.getByRole('button', { name: 'Fit all' }).click();
    await only(/^Late/, false);
    // the colours come from the look, not the width: every look on a computer, and two of them on a phone (#879)
    for (const [name, id] of LOOKS.filter(([, l]) => size === 'computer' || shots || l === null || l === 'waterline')) {
      await look(page, name, id);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.waitForTimeout(900);
        const ground = (await token(page, '--bg')).match(/\d+/g)!.map(Number);
        expect(ground[1] < 100, `${name} is ${scheme}`).toBe(scheme === 'dark');
        const where = `${id ?? 'current'}-${scheme}-${width}`;
        await map.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await shot(page, `map-${where}`);
        // the marks alone: the counts at sites stand over some of them
        const hide = await page.addStyleTag({ content: '[aria-label="Shipments waiting at sites"], .maplibregl-control-container { visibility: hidden }' });
        const [red, amber] = [await token(page, '--red'), await token(page, '--amber')];
        await only(/^Open exception/, true);
        if (Number(await map.getAttribute('data-ships')) > 0)
          await expect.poll(async () => triangles(await spots(page, map, red)), { message: `${where}: exceptions are triangles` }).toBeGreaterThan(0);
        await only(/^Late/, true);
        await page.waitForTimeout(400);
        const late = await spots(page, map, amber);
        expect(mostlyRound(late), `${where}: late is round: ${JSON.stringify(late)}`).toBe(true);
        await only(/^Late/, false);
        // the buttons that name each state show the same shapes
        const key = (n: RegExp) => state.getByRole('button', { name: n }).locator('i').evaluate(dot);
        expect(await key(/^Open exception/)).toEqual({ clip: expect.stringContaining('polygon(50% 6%'), colour: red });
        expect(await key(/^Late/)).toEqual({ clip: 'none', colour: amber });
        await hide.evaluate((e) => (e as Element).remove());
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForTimeout(900);
    await redBlind(page, `map-red-blind-${width}`);
    expect(app.errors).toEqual([]);
  });

test('Network’s map: a triangle is as easy to point at as the circle was, and the radar’s ring is one too', async ({ app, page }) => {
  test.setTimeout(300_000);
  await loadDemo(app);
  await app.open('network');
  const map = page.getByTestId('live-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await page.addStyleTag({ content: '[aria-label="Shipments waiting at sites"], .maplibregl-control-container { visibility: hidden }' });
  await page.getByRole('group', { name: 'State' }).getByRole('button', { name: /^Open exception/ }).click();
  await page.waitForTimeout(600);
  const red = await token(page, '--red');
  const box = (await map.boundingBox())!;
  const whole = (await spots(page, map, red)).filter((q) => q.foot >= q.top + 4 && q.h >= 11 && q.w >= 12);
  expect(whole.length, 'a triangle not covered by another').toBeGreaterThan(0);
  const [cx, cy] = [box.x + whole[0].x + whole[0].w / 2, box.y + whole[0].y + 9];
  // beside its narrow top there is no colour, but the pointer still meets it, as it met the circle
  for (const [dx, dy] of [[0, 0], [6, -3], [-6, -3], [0, 6]]) {
    await page.mouse.move(box.x + 4, box.y + box.height - 4);
    await expect(map.locator('canvas')).not.toHaveCSS('cursor', 'pointer');
    await page.mouse.move(cx + dx, cy + dy);
    await expect(map.locator('canvas'), `at ${dx}, ${dy}`).toHaveCSS('cursor', 'pointer');
  }
  await page.mouse.click(cx + 6, cy - 3);
  await expect(page.getByTestId('livemap-card')).toContainText('Open exception');

  await page.getByRole('button', { name: 'Fit all' }).click();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(1000);
  const ring = page.getByTestId('livemap-legend').locator('span').filter({ hasText: 'delay flagged by the radar' });
  if (await ring.count()) {
    await expect(ring.locator('svg')).toHaveAttribute('data-shape', 'triangle');
    // which places are flagged changes with the date, so the rings are looked at alone: no picked journey, and a filter
    // that leaves no shipment on the map; wide enough for two rings that overlap
    await page.getByTestId('livemap-card').getByRole('button', { name: /Back to the list/ }).click();
    await page.getByRole('group', { name: 'State' }).getByRole('button', { name: /^Late/ }).click();
    const [client, mode] = [page.locator('select').filter({ hasText: 'All clients' }), page.locator('select').filter({ hasText: 'All modes' })];
    const values = (l: typeof client) => l.locator('option').evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean));
    const none = async () => {
      for (const c of await values(client))
        for (const m of await values(mode)) {
          await client.selectOption(c);
          await mode.selectOption(m);
          await page.waitForTimeout(100);
          if ((await map.getAttribute('data-ships')) === '0') return true;
        }
      return false;
    };
    expect(await none(), 'a filter with no late shipment moving').toBe(true);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(600);
    expect(triangles(await spots(page, map, red, [28, 120], 90)), 'the ring on the map').toBeGreaterThan(0);
  }
  // a weather warning keeps its circle, on the map and in the legend
  await page.evaluate(() => (location.hash = 'radar'));
  await warnings(page);
  await page.evaluate(() => (location.hash = 'network'));
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(page.getByTestId('livemap-legend').locator('span').filter({ hasText: 'weather warning' }).locator('svg')).toHaveAttribute('data-shape', 'circle');
  await shot(page, 'map-rings-1440');
  await redBlind(page, 'map-rings-red-blind-1440');
  expect(app.errors).toEqual([]);
});

test('the radar and the weather list: critical is a diamond, a red warning a triangle, the rest circles', async ({ app, page }) => {
  test.setTimeout(300_000);
  // which disruptions the radar has found depends on the date, and on some it is only a carrier's, which has no line:
  // a day with one at a place (#879)
  await movableClock(page, Date.UTC(2026, 11, 29, 17));
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'radar'));
  const main = page.locator('main');
  await main.getByLabel('Duration').selectOption('8');
  await main.getByRole('button', { name: /^Trigger/ }).click();
  const rows = main.locator('button:has(svg [data-end])');
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  await warnings(page);
  const wx = page.getByRole('list', { name: 'Weather warnings' }).locator('button');
  await everywhere(page, 'radar', () => rows.first(), async (where) => {
    const [red, amber] = [await token(page, '--red'), await token(page, '--amber')];
    // each row: its dot and the end of its line agree
    const seen = await rows.evaluateAll((els) => els.map((e) => ({ clip: getComputedStyle(e.querySelector('i')!).clipPath, colour: getComputedStyle(e.querySelector('i')!).backgroundColor, end: e.querySelector('[data-end]')!.getAttribute('data-end') })));
    for (const q of seen) {
      expect(q.clip.startsWith('polygon(50% 0'), `${where}: ${JSON.stringify(q)}`).toBe(q.colour === red);
      expect(q.end, where).toBe(q.colour === red ? 'diamond' : 'circle');
    }
    expect(await wx.filter({ hasText: '(orange)' }).locator('i').first().evaluate(dot), where).toEqual({ clip: 'none', colour: amber });
    expect(await wx.filter({ hasText: '(red)' }).locator('i').first().evaluate(dot), where).toEqual({ clip: expect.stringContaining('polygon(50% 6%'), colour: red });
  });
  if (shots) await everywhere(page, 'weather', () => wx.last(), () => Promise.resolve());
  await wx.first().scrollIntoViewIfNeeded();
  await redBlind(page, 'weather-red-blind-1440');
  expect(app.errors).toEqual([]);
});

test('the sketch, where map graphics cannot start: an open exception is a triangle that opens like the rest', async ({ app, page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return /webgl/.test(kind) ? null : (get as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as never;
  });
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'network'));
  const main = page.locator('main');
  await expect(main).toContainText('Schematic projection', { timeout: 30_000 });
  const tri = main.locator('svg path[fill="var(--red)"]');
  const hit = main.locator('svg circle[fill="var(--red)"]');
  expect(await hit.count(), 'an open exception on the sketch').toBeGreaterThan(0);
  expect(await tri.count()).toBe(await hit.count());
  expect(await hit.evaluateAll((els) => els.every((e) => getComputedStyle(e).fillOpacity === '0' && e.getAttribute('r') === '4.5'))).toBe(true);
  await everywhere(page, 'sketch', () => hit.first(), async (where) => {
    await expect(main.locator('span', { hasText: /^ ?open exception$/ }).locator('i'), where).toHaveCSS('clip-path', /polygon/);
    await expect(main.locator('span', { hasText: /^ ?late$/ }).locator('i'), where).toHaveCSS('clip-path', 'none');
  });
  await redBlind(page, 'sketch-red-blind-1440');
  await hit.last().dispatchEvent('mouseover');
  await hit.last().dispatchEvent('click');
  await expect(page.getByRole('dialog').or(page.getByRole('complementary')).first()).toBeVisible();
});

test('the risk cascade: a node lost or run out has a ring round it', async ({ app, page }) => {
  test.setTimeout(300_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Risk & resilience/ }).click();
  const cas = page.locator('main').getByLabel('Risk cascade', { exact: true });
  await expect(cas).toContainText('with a ring round it');
  const view = page.getByTestId('risk-cascade');
  await view.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await cas.locator('#cascade-day').fill('12');
  await page.waitForTimeout(600);
  if (shots) await everywhere(page, 'cascade-3d', () => view, () => Promise.resolve()); // pictures only: scenelook checks that it follows the look
  await redBlind(page, 'cascade-3d-red-blind');
  await cas.getByRole('button', { name: 'Flat', exact: true }).click();
  const flat = page.getByRole('img', { name: 'Risk cascade, flat view' });
  await everywhere(page, 'cascade-flat', () => flat, async (where) => {
    const red = await flat.locator('g > [fill="var(--red)"]').count();
    expect(red, `${where}: the node lost and some run out`).toBeGreaterThan(1);
    expect(await flat.locator('[data-out]').count(), where).toBe(red);
  });
  await redBlind(page, 'cascade-flat-red-blind');
  expect(app.errors).toEqual([]);
});
