// Visuals (#835): a process card opens into a live flow of the hub's own counts (each stage a button that opens it,
// a table with the same facts, a drawer that starts or says so, a still frame with reduced motion); the Executive
// home's pulse shows range bands and a radial health view whose wedges open Processes; the control room opens from
// the Tower and the command palette, full screen, with counts, a ticker and a map (a flat 2D map where asked), and
// Esc returns to the app. WebGL or WebGPU may be off headless, so the fallbacks and the controls are what is asserted.
import { mkdirSync } from 'node:fs';
import { test, expect, loadDemo, WITH_3D } from './fixtures';
import { PROCESSES } from '../../src/kernel/processes';

test.use(WITH_3D);

const LIVE = PROCESSES.filter((d) => d.status === 'live').length;
const SHOTS = 'test-results/visuals';

test('process flow: live dots from the hub, a table, a still frame and a stage link', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  mkdirSync(SHOTS, { recursive: true });
  await loadDemo(app);
  const main = page.locator('main');
  await page.locator('nav[aria-label="Apps"] button[title^="Processes"]').click();
  const card = main.getByTestId('process-control-tower');
  await card.getByRole('button', { name: 'See it flow' }).click();
  const flow = card.getByRole('group', { name: 'Flow of Control tower' });
  await expect(flow).toBeVisible({ timeout: 30_000 });
  await expect(flow.getByTestId('flow-drawer')).toHaveText(/Drawn with WebGPU|Drawn with WebGL|Drawn in 2D|could not start/, { timeout: 30_000 });
  await expect(flow.getByTestId('flow-legend')).toContainText(/Each dot is (one item|up to \d+ items)/);
  await expect(flow.getByTestId('flow-legend')).toContainText('Simulated data');
  await expect(flow.getByTestId('flow-legend').locator('[data-shape="triangle"]')).toHaveCount(1);
  await expect(flow.getByTestId('flow-legend').locator('[data-shape="circle"]')).toHaveCount(2);
  // the stage counts are the card's own (the simulator keeps moving, so both are read together)
  const countOf = async (loc: import('@playwright/test').Locator) => /(\d+) not acknowledged/.exec(await loc.innerText())?.[1];
  await expect
    .poll(async () => {
      const [a, b] = await Promise.all([countOf(card.getByRole('button', { name: 'Open stage: Detect', exact: true })), countOf(flow.getByTestId('flow-stage-detect'))]);
      return a != null && a === b;
    }, { timeout: 30_000 })
    .toBe(true);
  await flow.getByRole('button', { name: 'Show as a table' }).click();
  await expect(flow.getByRole('table', { name: 'Stages of Control tower, as a table' })).toContainText(/Detect( \(now\))?\d+ not acknowledged/);
  await page.waitForTimeout(800);
  await card.screenshot({ path: `${SHOTS}/process-flow.png` });
  // a stage opens where it is worked
  await flow.getByTestId('flow-stage-detect').click();
  await expect(page).toHaveURL(/#exceptions$/);

  // with reduced motion the drawing is one still frame
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.locator('nav[aria-label="Apps"] button[title^="Processes"]').click();
  const o2d = main.getByTestId('process-order-to-delivery');
  await o2d.getByRole('button', { name: 'See it flow' }).click();
  await expect(o2d.getByTestId('flow-drawer')).toContainText('still (reduced motion)', { timeout: 30_000 });
  expect(app.errors).toEqual([]);
});

test('executive pulse: range bands, real-change markers and a radial view that opens Processes', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  mkdirSync(SHOTS, { recursive: true });
  await loadDemo(app);
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Choose a path' }).click();
  await page.getByRole('menu', { name: 'Paths' }).getByRole('menuitemradio', { name: /^Executive/ }).click();
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: /^Home/ }).click();
  const pulse = main.getByRole('region', { name: 'Pulse' });
  await expect(pulse).toBeVisible({ timeout: 30_000 });
  await expect(pulse).toContainText('Simulated shipments');
  const onTime = pulse.getByTestId('pulse-onTime');
  await expect(onTime).toContainText('On-time rate');
  await expect(onTime.getByRole('img', { name: /On-time rate: .*likely range/ })).toBeVisible();
  await expect(onTime.getByRole('img', { name: /Against the 28 days before/ })).toBeVisible();
  const radial = pulse.getByTestId('exec-radial');
  await expect(radial.locator('[data-testid^="radial-"]')).toHaveCount(LIVE);
  await pulse.screenshot({ path: `${SHOTS}/exec-pulse.png` });
  await radial.getByTestId('radial-control-tower').click();
  await expect(page).toHaveURL(/#processes$/);
  expect(app.errors).toEqual([]);
});

test('control room: from the Tower and the palette, counts, ticker, map, Esc returns', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  mkdirSync(SHOTS, { recursive: true });
  await loadDemo(app);
  await page.getByRole('navigation', { name: 'Apps' }).getByRole('button', { name: /^Tower/ }).click();
  await page.locator('main').getByRole('button', { name: 'Open the control room' }).click();
  const room = page.getByRole('dialog', { name: 'Control room' });
  await expect(room).toBeVisible({ timeout: 30_000 });
  await expect(room.getByTestId('cr-simulated')).toContainText('simulated');
  await expect(room.getByTestId('cr-counts')).toContainText('Open exceptions');
  await expect(room.getByTestId('cr-counts')).toContainText('Decisions waiting');
  await expect(room.getByRole('region', { name: 'Exceptions ticker' })).toBeVisible();
  await expect(room.getByRole('region', { name: 'Radar warnings' })).toBeVisible();
  await expect(room.getByTestId('cr-legend')).toContainText(/Globe in WebGL|Flat map \(2D\)/, { timeout: 30_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${SHOTS}/control-room.png` });
  await page.keyboard.press('Escape');
  await expect(room).toBeHidden();
  await expect(page.locator('main')).toBeVisible();

  // the flat map where 3D is not wanted, opened from the command palette
  await page.evaluate(() => localStorage.setItem('4pl.drawing', '2d'));
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder(/a command/).fill('control room');
  await page.getByRole('button', { name: /^Open the control room \(full-screen/ }).click();
  await expect(room).toBeVisible({ timeout: 30_000 });
  await expect(room.getByTestId('cr-flat-map')).toBeVisible();
  await expect(room.getByTestId('cr-legend')).toContainText('Flat map (2D)');
  await page.waitForTimeout(500);
  // the land is filled in (#1033): the grid, lanes and dots alone cover far less than this share of the map
  const filled = await room.getByTestId('cr-flat-map').evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] === 255) n++;
    return n / (px.length / 4);
  });
  expect(filled).toBeGreaterThan(0.12);
  await page.screenshot({ path: `${SHOTS}/control-room-2d.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/control-room-2d-390.png` });
  await room.getByRole('button', { name: 'Exit (Esc)' }).click();
  await expect(room).toBeHidden();
  await page.evaluate(() => localStorage.removeItem('4pl.drawing'));
  expect(app.errors).toEqual([]);
});
