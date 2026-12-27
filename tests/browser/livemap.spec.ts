// Network → Map (#845): the live map opens with the tab, its figures add up, filters narrow the map and the list
// together, a shipment and a site open beside the map, and nothing is fetched from outside the app's folder. Where
// map graphics cannot start, the sketch is shown instead.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

const num = (s: string | null | undefined) => Number((s ?? '').replace(/\D/g, ''));

/** The figures on the screen, read together: exceptions and positions are worked out again as the demo runs, so two readings a moment apart need not agree. */
const figures = (page: Page) =>
  page.evaluate(() => {
    const digits = (t: string | null | undefined) => Number((t ?? '').replace(/\D/g, ''));
    const summary = document.querySelector('[data-testid="livemap-summary"]')?.textContent ?? '';
    const pressed = document.querySelector('[aria-label="State"] [aria-pressed="true"]')?.textContent;
    const list = document.querySelector('aside[aria-label="Shipments on the map"]')?.textContent ?? '';
    return {
      marks: [...document.querySelectorAll('[data-testid="livemap-site"]')].reduce((a, b) => a + digits(b.textContent), 0),
      waiting: digits(/([\d,]+) waiting/.exec(summary)?.[1]),
      pressed: digits(pressed),
      listed: digits(/([\d,]+) shipments?, exceptions/.exec(list)?.[1]),
    };
  });
/** Waits for two of the figures to agree. */
const agree = (page: Page, a: 'marks' | 'pressed', b: 'waiting' | 'listed') => expect.poll(async () => ((f) => f[a] - f[b])(await figures(page)), { message: `${a} equals ${b}` }).toBe(0);

test('live map: figures add up, filters, a shipment and a site, no outside request', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  const before = app.outside.length;
  await app.open('network');
  const map = page.getByTestId('live-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await expect(page.getByRole('region', { name: /Map of active shipments/ })).toBeVisible();

  // moving + waiting + the rest named in the line below is every open shipment
  const text = (await page.getByTestId('livemap-summary').innerText()).replace(/,(?=\d{3})/g, '');
  const m = /(\d+) shipments? moving, (\d+) waiting at \d+ sites?\s+(\d+) open(.*)/s.exec(text);
  expect(m, text).toBeTruthy();
  const rest = [...m![4].matchAll(/(\d+) (?:not started|due, delivery|at a place)/g)].reduce((a, x) => a + Number(x[1]), 0);
  expect(Number(m![1]) + Number(m![2]) + rest, text).toBe(Number(m![3]));
  await expect(page.getByTestId('livemap-summary')).toContainText('simulated');
  // the waiting ones are the counts on the site markers
  await agree(page, 'marks', 'waiting');

  // a state filter shows what its button counts
  const state = page.getByRole('group', { name: 'State' });
  const exc = state.getByRole('button', { name: /^Open exception/ });
  await exc.click();
  await expect(exc).toHaveAttribute('aria-pressed', 'true');
  const aside = page.getByRole('complementary', { name: 'Shipments on the map' });
  await agree(page, 'pressed', 'listed');
  await expect(page.getByTestId('livemap-summary')).toContainText('open in this filter');
  await page.getByLabel('Mode', { exact: true }).selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(exc).toHaveAttribute('aria-pressed', 'false');

  // the first shipment listed opens beside the map, then in full
  const row = aside.getByRole('list', { name: 'Shipments' }).getByRole('button').first();
  await row.click();
  const card = page.getByTestId('livemap-card');
  await expect(card.getByRole('heading', { level: 2 })).toContainText(/\d/);
  await expect(card.getByRole('list', { name: 'Legs' }).getByRole('listitem').first()).toBeVisible();
  await card.getByRole('button', { name: /Back to the list/ }).click();

  // the map is still zoomed in: markers out of view are not there to be tabbed to, and focusing one never shifts them
  const layer = page.getByRole('group', { name: 'Shipments waiting at sites' });
  await expect
    .poll(() =>
      layer.evaluate((el) => {
        const v = el.getBoundingClientRect();
        const bs = [...el.querySelectorAll('button')];
        for (const b of bs) b.focus();
        const out = bs.filter((b) => {
          const r = b.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          return x < v.left - 1 || x > v.right + 1 || y < v.top - 1 || y > v.bottom + 1;
        });
        return out.length + el.scrollLeft + el.scrollTop;
      }),
    )
    .toBe(0);
  await page.getByRole('button', { name: 'Fit all' }).click();
  // everything is in view again
  await agree(page, 'marks', 'waiting');

  // a site marker opens the site; a marker standing for several offers each of them
  const site = page.getByTestId('livemap-site').first();
  await site.click();
  const panel = page.getByTestId('livemap-site-panel');
  const several = aside.getByRole('group', { name: 'Sites' });
  await expect(panel.or(several)).toBeVisible();
  if (await several.isVisible()) {
      await several.getByRole('button').first().click();
  }
  await expect(panel).toContainText('Waiting now');
  await expect(panel).toContainText('Arriving in 48 hours');
  // the count and the rows below it, read together
  await expect
    .poll(() =>
      panel.evaluate((el) => {
        const n = Number(/Waiting now\s*(\d+)/.exec(el.textContent ?? '')?.[1] ?? -1);
        return Math.min(40, n) - el.querySelectorAll('[aria-label="Waiting now"] li').length;
      }),
    )
    .toBe(0);
  await panel.getByRole('button', { name: /Back to the list/ }).click();

  await aside.getByRole('list', { name: 'Shipments' }).getByRole('button').first().click();
  const ref = (await card.getByRole('heading', { level: 2 }).locator('.mono').innerText()).trim();
  await card.getByRole('button', { name: 'Open the shipment' }).click();
  await expect(page.getByRole('dialog').or(page.getByRole('complementary')).filter({ hasText: ref }).first()).toBeVisible();

  expect(app.outside.slice(before), 'outside requests while the map drew').toEqual([]);
  expect(app.errors).toEqual([]);
});

test('live map: a weather warning is listed apart from the radar, and opens the shipments heading in', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'radar'));
  await page.getByRole('button', { name: 'Add a practice warning' }).click();
  await expect(page.locator('section[aria-label="Weather warned ahead"]').getByRole('status')).toContainText('made up');
  await app.open('network');
  await expect(page.getByTestId('live-map')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const alerts = page.getByTestId('livemap-alerts');
  const wx = alerts.getByRole('button', { name: /Heavy rain \(orange\) on Pune district/ });
  await expect(wx).toContainText('heading in');
  // the demo book differs each time: now and then nothing is due through it
  const heading = num(/(\d+) shipments? heading in/.exec(await wx.innerText())?.[1]);
  await expect(page.getByTestId('livemap-legend')).toContainText('weather warning');
  await wx.click();
  const panel = page.getByTestId('livemap-alert');
  await expect(panel).toContainText('Practice: made up');
  await expect(panel).toContainText('not measured delay');
  // a shipment opened from here goes back here
  if (heading && (await panel.getByRole('listitem').count())) {
    await panel.getByRole('listitem').first().getByRole('button').click();
    await page.getByTestId('livemap-card').getByRole('button', { name: /Back to/ }).click();
    await expect(panel).toBeVisible();
  }
  await panel.getByRole('button', { name: 'Open on the radar' }).click();
  await expect(page.locator('section[aria-label="Weather warned ahead"]')).toBeVisible({ timeout: 30_000 });
  expect(app.errors).toEqual([]);
});

test('live map: lanes by a measure, and a look ahead marked as expected', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await expect(page.getByTestId('live-map')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const aside = page.getByRole('complementary', { name: 'Shipments on the map' });

  await page.getByLabel('Lane colours').selectOption('onTime');
  const lanes = page.getByTestId('livemap-lanes');
  await expect(lanes).toContainText('worst first');
  await expect(lanes).toContainText('Simulated.');
  const legend = page.getByTestId('livemap-legend');
  await expect(legend).toContainText('fewer than 3 delivered');
  const lane = lanes.getByRole('button').first();
  const name = (await lane.innerText()).split('\n')[0].trim();
  await lane.click();
  await expect(aside.getByRole('heading', { level: 2 })).toContainText(name);
  expect(await aside.getByRole('list', { name: 'Shipments' }).getByRole('button').count()).toBeGreaterThan(0);
  await aside.getByRole('button', { name: 'Show all' }).click();
  await page.getByLabel('Lane colours').selectOption('');
  await expect(lanes).toBeHidden();

  // ahead: every shipment is still counted once, and nothing reads as if it had happened
  const summary = page.getByTestId('livemap-summary');
  await page.getByLabel('Look ahead').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('livemap-ahead')).toContainText('in 3 days: expected, not actual');
  await expect(summary).toContainText('expected to be moving');
  await expect(summary).toContainText('delays, exceptions and disruptions as known now');
  const t = (await summary.innerText()).replace(/,(?=\d{3})/g, '');
  const parts = /(\d+) shipments? expected to be moving, (\d+) waiting/.exec(t)!;
  const rest = [...t.split('open now')[1].matchAll(/(\d+) (?:not started|due for|at a place)/g)].reduce((a, x) => a + Number(x[1]), 0);
  expect(Number(parts[1]) + Number(parts[2]) + rest, t).toBe(num(/(\d+) open now/.exec(t)?.[1]));
  await expect(legend).not.toContainText('GPS');
  await page.getByRole('button', { name: 'Back to now' }).click();
  await expect(summary).not.toContainText('expected to be');
  expect(app.errors).toEqual([]);
});

test('live map: on a phone the map keeps its height and the list scrolls with it', async ({ app, page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await loadDemo(app);
  await app.open('network');
  const map = page.getByTestId('live-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await page.getByLabel('Look ahead').fill('3');
  expect((await map.boundingBox())!.height).toBeGreaterThan(300);
  const row = page.getByRole('list', { name: 'Shipments' }).getByRole('button').nth(20);
  // the list is redrawn as positions move, which can replace the row in the middle of a scroll (#879)
  await expect(async () => {
    await row.scrollIntoViewIfNeeded({ timeout: 2_000 });
    await expect(row).toBeInViewport({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
});

test('live map: with a tile address set that cannot be read, it says so and the built-in map stays', async ({ app, page }) => {
  test.setTimeout(120_000);
  const asked: string[] = [];
  await page.route('https://tiles.example.com/**', (r) => (asked.push(r.request().url()), r.abort()));
  await page.addInitScript(() => Object.defineProperty(window, '__BACKEND', { get: () => ({ mapTilesUrl: 'https://tiles.example.com' }), set: () => {} }));
  await loadDemo(app);
  await app.open('network');
  const map = page.getByTestId('live-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const note = page.getByTestId('livemap-tiles');
  await expect(note).toContainText('Zoom in on a market');
  await page.locator('[data-testid="livemap-site"][title*="Chennai"]').first().click();
  const several = page.getByRole('group', { name: 'Sites', exact: true });
  const panel = page.getByTestId('livemap-site-panel');
  await expect(panel.or(several)).toBeVisible();
  if (await several.isVisible()) await several.getByRole('button', { name: /Chennai/ }).first().click();
  await expect(panel).toBeVisible();
  await expect(note).toContainText('Streets could not be loaded', { timeout: 30_000 });
  // one site opens at its streets, closer than the built-in map goes
  await expect.poll(async () => Number(await map.getAttribute('data-zoom')), { timeout: 15_000 }).toBeGreaterThan(10);
  await expect(page.getByTestId('livemap-site').first()).toBeVisible();
  expect(asked.length).toBeGreaterThan(0);
});

test('live map: without WebGL the sketch is shown, and says so', async ({ app, page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...a: unknown[]) {
      return /webgl/i.test(type) ? null : (get as (...x: unknown[]) => unknown).call(this, type, ...a);
    } as typeof get;
  });
  await loadDemo(app);
  await app.open('network');
  await expect(page.locator('main')).toContainText('could not start map graphics', { timeout: 30_000 });
  await expect(page.getByRole('img', { name: /Map of active shipments/ })).toBeVisible();
});
