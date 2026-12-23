// Live network flows on the maps (#833): Network → Lanes map → Live flows draws shipments as moving trails with a time
// slider, on the GPU (deck.gl: WebGPU where offered, else WebGL2), with the same facts in a summary and a table. With
// no GPU the trails draw on a 2D canvas instead; with reduced motion nothing animates. A planned trip plays along its
// route. Nothing is fetched from outside the app. Screenshots go to test-results/ for a look.
import { ahead, movableClock, test, expect, loadDemo, type App, WITH_3D } from './fixtures';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

test.use(WITH_3D);

const shots = 'test-results/mapflows';

async function openFlows(app: App) {
  const { page } = app;
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  await page.getByTestId('lanemap-flows').check();
  const flows = page.getByTestId('lanemap-flowlayer');
  await expect(flows).toBeVisible({ timeout: 60_000 });
  await expect(flows).not.toHaveAttribute('data-drawn', '', { timeout: 30_000 });
  return flows;
}

async function scrubTo(app: App, frac: number) {
  const scrub = app.page.getByTestId('lanemap-flowlayer-scrub');
  const [min, max] = await scrub.evaluate((el: HTMLInputElement) => [Number(el.min), Number(el.max)]);
  await scrub.fill(String(Math.round(min + (max - min) * frac)));
}

/** Where the 2D canvas has drawn shipment dots the pointer can reach: solid spots in a mode's legend colour. */
async function drawnDots(app: App) {
  return app.page.getByTestId('lanemap-flowlayer-canvas').evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const colours = [...document.querySelectorAll<HTMLElement>('[data-testid="lanemap-flowlayer"] i')]
      .map((i) => getComputedStyle(i).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/))
      .flatMap((m) => (m ? [m.slice(1).map(Number)] : []));
    const { data, width, height } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
    const box = c.getBoundingClientRect();
    const solid = (x: number, y: number, [r, g, b]: number[]) => {
      const i = (y * width + x) * 4;
      return data[i + 3] === 255 && data[i] === r && data[i + 1] === g && data[i + 2] === b;
    };
    const dots: { x: number; y: number }[] = [];
    for (let y = 2; y < height - 2; y++)
      for (let x = 2; x < width - 2; x++) {
        // a trail is see-through and narrower than this; a dot is neither
        if (!colours.some((k) => [[0, 0], [-2, 0], [2, 0], [0, -2], [0, 2]].every(([dx, dy]) => solid(x + dx, y + dy, k)))) continue;
        const at = { x: box.left + (x * box.width) / width, y: box.top + (y * box.height) / height };
        if (dots.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < 10)) continue;
        if (document.elementFromPoint(at.x, at.y)?.closest('.maplibregl-canvas-container')) dots.push(at);
      }
    return dots;
  });
}

test('live flows: trails on the GPU, a time slider, colour by status, and the same facts in words', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  const outsideBefore = app.outside.length;
  const flows = await openFlows(app);
  const drawn = await flows.getAttribute('data-drawn');
  console.log(`flows drawn with ${drawn} (tier ${await flows.getAttribute('data-tier')})`);
  expect(['webgpu', 'webgl2']).toContain(drawn);
  await expect(page.getByTestId('lanemap-flowlayer-engine')).toContainText(/Drawn with (WebGPU|WebGL2)/);
  // playing on open: the clock moves
  await expect(flows).toHaveAttribute('data-playing', '1');
  const t0 = Number(await flows.getAttribute('data-t'));
  // wait for the change, not for a fixed moment: software drawing can take longer than that over one frame
  await expect.poll(async () => Number(await flows.getAttribute('data-t')), { message: 'the clock moves while playing' }).not.toBe(t0);
  await page.getByTestId('lanemap-flowlayer-play').click();
  await expect(flows).toHaveAttribute('data-playing', '0');

  // back to now: shipments are placed, and the words say how many and where the positions come from
  await page.getByTestId('lanemap-flowlayer-now').click();
  await expect(page.getByTestId('lanemap-flowlayer-time')).toContainText('now');
  await expect.poll(async () => Number(await flows.getAttribute('data-heads'))).toBeGreaterThan(0);
  const summary = page.getByTestId('lanemap-flowlayer-summary');
  await expect(summary).toContainText(/\d+ moving \(ocean \d+, air \d+, road \d+\), \d+ waiting between legs/);
  await expect(summary).toContainText('milestone times');
  await expect(summary).toContainText('Simulated');
  // the table sits in the side panel and lists the shipments, each a button that opens it
  const table = page.getByTestId('lanemap-flow-slot').getByTestId('lanemap-flowlayer-table');
  await expect(table.getByRole('table', { name: 'Shipments at the chosen time' })).toBeVisible();
  await expect(table.locator('tbody tr').first().getByRole('button')).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/lanes-now.png` });

  // the slider: two days back is measured, the far end is expected and says so
  await scrubTo(app, 0.5);
  await expect(page.getByTestId('lanemap-flowlayer-time')).toContainText('ago');
  await scrubTo(app, 1);
  await expect(page.getByTestId('lanemap-flowlayer-time')).toContainText('expected');
  await expect(summary).toContainText('expected, an estimate');
  await page.screenshot({ path: `${shots}/lanes-expected.png` });

  // colour by status shows the status legend
  await page.getByTestId('lanemap-flowlayer-now').click();
  await page.getByTestId('lanemap-flowlayer-colour').selectOption('status');
  await expect(flows).toContainText('Late');
  await expect(flows).toContainText('On time');

  // hexagons raised in 3D
  await page.getByTestId('lanemap-hex').selectOption('ships');
  await page.getByTestId('lanemap-flowlayer-3d').check();
  await expect.poll(async () => Number(await flows.getAttribute('data-hex')), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/lanes-3d.png` });

  expect(app.outside.slice(outsideBefore).filter((u) => !ALLOWED_HOSTS.includes(new URL(u).hostname))).toEqual([]);
  expect(app.errors.filter((e) => !/WebGL|GPU|webgpu/i.test(e))).toEqual([]);
});

test('live flows with no GPU: the same trails on a 2D canvas, with the slider and the table', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  // a browser with neither WebGPU nor WebGL: MapLibre cannot start either
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (/webgl|webgpu/i.test(kind)) return null;
      return (orig as (...a: unknown[]) => RenderingContext | null).call(this, kind, ...rest);
    } as typeof orig;
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true });
  });
  const flows = await openFlows(app);
  await expect(page.getByTestId('lane-map')).toHaveAttribute('data-state', 'failed', { timeout: 30_000 });
  await expect(flows).toHaveAttribute('data-drawn', 'canvas');
  await expect(flows).toHaveAttribute('data-tier', 'none');
  await expect(page.getByTestId('lanemap-flowlayer-canvas')).toBeVisible();
  await expect(page.getByTestId('lanemap-flowlayer-engine')).toContainText('2D canvas');
  await page.getByTestId('lanemap-flowlayer-now').click();
  await expect.poll(async () => Number(await flows.getAttribute('data-heads'))).toBeGreaterThan(0);
  await expect(page.getByTestId('lanemap-flowlayer-summary')).toContainText(/\d+ moving/);
  await expect(page.getByTestId('lanemap-flowlayer-table').getByRole('table')).toBeVisible();
  // hexagons have no map to sit on, so the canvas draws them
  await page.getByTestId('lanemap-hex').selectOption('ships');
  await expect.poll(async () => Number(await flows.getAttribute('data-hex')), { timeout: 30_000 }).toBeGreaterThan(0);
  await scrubTo(app, 0.2);
  await expect(page.getByTestId('lanemap-flowlayer-time')).toContainText('ago');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/lanes-canvas.png` });
});

test('live flows with reduced motion: a still frame the slider moves', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const flows = await openFlows(app);
  await expect(flows).toHaveAttribute('data-reduced', '1');
  await expect(flows).toHaveAttribute('data-playing', '0');
  await expect(page.getByTestId('lanemap-flowlayer-play')).toBeDisabled();
  const t0 = await flows.getAttribute('data-t');
  await page.waitForTimeout(800);
  expect(await flows.getAttribute('data-t')).toBe(t0);
  await expect(page.getByTestId('lanemap-flowlayer-engine')).toContainText('reduced motion');
  await scrubTo(app, 0.3);
  expect(await flows.getAttribute('data-t')).not.toBe(t0);
});

test('a planned trip plays along its route, its positions called planned', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  for (let i = 0; i < 4; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Trips', exact: true }).click();
  const view = main.getByLabel('Trip planning');
  const later = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
  await view.getByLabel('Day').fill(later);
  await view.getByRole('button', { name: /^Plan trips for \d+ orders?$/ }).click();
  await expect(view.getByTestId('trip-summary')).toContainText(/\d+ trucks? instead of \d+/, { timeout: 60_000 });
  const trip = view.getByTestId('trip').first();
  await trip.getByRole('button', { name: 'Show on a map' }).click();
  await expect(trip.getByTestId('trip-route')).toContainText('Along the roads:', { timeout: 60_000 });
  await trip.getByTestId('trip-play').check();
  const flows = trip.getByTestId('trip-flowlayer');
  await expect(flows).toBeVisible({ timeout: 60_000 });
  await expect(flows).not.toHaveAttribute('data-drawn', '', { timeout: 30_000 });
  await expect(flows).toContainText('Planned positions, an estimate');
  const scrub = trip.getByTestId('trip-flowlayer-scrub');
  const [min, max] = await scrub.evaluate((el: HTMLInputElement) => [Number(el.min), Number(el.max)]);
  await scrub.fill(String(Math.round(min + (max - min) * 0.3)));
  await expect(flows).toHaveAttribute('data-heads', '1');
  await expect(trip.getByTestId('trip-flowlayer-table')).toContainText('Leg');
  await page.waitForTimeout(500);
  await trip.screenshot({ path: `${shots}/trip.png` });
  expect(app.errors.filter((e) => !/WebGL|GPU|webgpu/i.test(e))).toEqual([]);
});

test('live flows drawn in 2D over a working map: hover finds a shipment, and on a phone the controls leave the map clear', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.addInitScript(() => localStorage.setItem('fourpl.flowsGpu', 'none'));
  const flows = await openFlows(app);
  await expect(flows).toHaveAttribute('data-drawn', 'canvas');
  await expect(page.getByTestId('lane-map')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await page.getByTestId('lanemap-flowlayer-now').click();
  // the words are for the moment drawn, not a rounded one
  const time = ((await page.getByTestId('lanemap-flowlayer-time').textContent()) ?? '').split(' · ')[0].trim();
  await expect(page.getByTestId('lanemap-flowlayer-summary')).toContainText(`At ${time}:`);
  // point at a dot that is drawn: where the dots are depends on the practice data, and sweeping the map for one took
  // from seconds to minutes
  const tip = page.getByTestId('lanemap-flowlayer-hover');
  let tries = 0;
  await expect(async () => {
    const dots = await drawnDots(app);
    expect(dots.length, 'dots are drawn clear of the controls').toBeGreaterThan(0);
    const dot = dots[tries++ % dots.length];
    await page.mouse.move(dot.x, dot.y);
    await expect(tip, 'a dot answers the pointer').toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  // one tooltip at a time: the lane or site under the dot holds its own back
  await expect(page.getByTestId('lanemap-hover')).toHaveCount(0);
  await page.mouse.move(5, 5);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('lanemap-flow-slot').getByTestId('lanemap-flowlayer')).toBeVisible();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/lanes-phone.png` });
  const m = (await page.getByTestId('lane-map').boundingBox())!;
  const c = (await flows.boundingBox())!;
  expect(c.y, 'the controls sit under the map').toBeGreaterThanOrEqual(m.y + m.height - 1);
});

test('a port strike pulses at its port, with the shipments it touches ringed and listed', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await movableClock(page);
  await loadDemo(app);
  // the guided demo's strike: its news travels in about a minute, an ordinary trigger's takes hours
  await page.getByRole('button', { name: 'Guided demo' }).click();
  const strike = page.getByRole('button', { name: 'Trigger the strike' });
  for (let i = 0; i < 6 && !(await strike.count()); i++) await page.getByRole('button', { name: /^Next/ }).click();
  await strike.click();
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  await page.getByTestId('lanemap-flows').check();
  const flows = page.getByTestId('lanemap-flowlayer');
  // wait for the strike itself: the practice data can already hold another incident with a pulse of its own
  const strikeRow = page.getByTestId('lanemap-flowlayer-incidents').getByRole('listitem').filter({ hasText: /at Nhava Sheva.*: \d+ tracked shipments? touched/ });
  await ahead(page, strikeRow.first(), 'the radar finds the strike');
  await expect(strikeRow.first(), 'it has a place, so it pulses').not.toContainText('no pulse');
  expect(Number(await flows.getAttribute('data-pulses'))).toBeGreaterThan(0);
  await page.getByTestId('lanemap-flowlayer-now').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shots}/lanes-strike.png` });
});
