// Seeing uncertainty and risk (#834): the twin's futures fan with a lever rerun in the background, the risk cascade
// on the stress test, and the supply plan surface. Headless browsers may have no WebGL: each visual must then show
// its flat view and say so; where 3D draws, its canvas is there. The flat view, the controls and the table or summary
// carry the same facts either way.
import { test, expect, loadDemo, prepare, type App, WITH_3D } from './fixtures';

test.use(WITH_3D);

/** The visual drew in 3D (and has a canvas) or says it is flat; either way the flat view opens on request. */
async function drawnOrFlat(app: App, testId: string, flatLabel: string) {
  const { page } = app;
  const frame = page.getByTestId(testId);
  await expect(frame).toHaveAttribute('data-mode', /^(3d-webgpu|3d-webgl|unavailable)$/, { timeout: 30_000 });
  const mode = await frame.getAttribute('data-mode');
  if (mode?.startsWith('3d')) {
    await expect(frame.locator('canvas')).toHaveCount(1);
    await expect(page.getByTestId(`${testId}-drawn`)).toContainText(mode === '3d-webgpu' ? 'drawn with WebGPU' : 'drawn with WebGL');
    await frame.getByRole('button', { name: 'Flat', exact: true }).click();
    await expect(frame).toHaveAttribute('data-mode', 'flat');
  } else await expect(page.getByTestId(`${testId}-drawn`)).toContainText('cannot draw 3D');
  await expect(frame.getByRole('img', { name: flatLabel })).toBeVisible();
  return mode;
}

/** No two names showing on the risk cascade cover each other (#1025). */
async function namesApart({ page }: App) {
  const frame = page.getByTestId('risk-cascade');
  await expect(frame).toHaveAttribute('data-mode', /^(3d-webgpu|3d-webgl|unavailable|flat)$/, { timeout: 30_000 });
  await frame.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const names = () => frame.evaluate((el) => {
    const svg = [...el.querySelectorAll('svg[aria-label="Risk cascade, flat view"] g > text')];
    const names = svg.length ? svg : [...el.querySelectorAll('canvas ~ div > div')].filter((d) => d.textContent && getComputedStyle(d).visibility === 'visible');
    const b = names.map((n) => ({ t: n.textContent, r: n.getBoundingClientRect() }));
    const clashes = b.flatMap((p, i) => b.slice(i + 1).filter((q) => p.r.left < q.r.right - 1 && p.r.right > q.r.left + 1 && p.r.top < q.r.bottom - 3 && p.r.bottom > q.r.top + 3).map((q) => `${p.t} / ${q.t}`));
    return { shown: b.length, clashes };
  });
  // a slow first frame has not placed the names yet
  await expect.poll(async () => (await names()).shown, { timeout: 15_000 }).toBeGreaterThan(1);
  expect((await names()).clashes).toEqual([]);
  await frame.screenshot({ path: test.info().outputPath(`risk-390-${await frame.getAttribute('data-mode')}.png`) });
}

test('futures fan and risk cascade on the demo book', async ({ app }) => {
  const { page } = app;
  test.setTimeout(300_000);
  await loadDemo(app);
  const main = page.locator('main');

  // the futures fan, on Twin → What if
  await page.evaluate(() => (location.hash = 'twin'));
  const fan = main.getByLabel('Futures fan', { exact: true });
  await expect(fan).toBeVisible({ timeout: 90_000 });
  await expect(fan).toContainText('Simulated');
  await expect(fan.getByRole('table', { name: 'Futures fan as a table' }).getByRole('row')).toHaveCount(6);
  await expect(page.getByTestId('fan-summary')).toContainText(/80% of futures between/);
  await drawnOrFlat(app, 'futures-fan', 'Futures fan, flat view');
  // pick a shipment with a lever open and pull it: the rerun comes back from the background worker
  const pick = fan.getByLabel('Shipment for the futures fan');
  const values = await pick.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  let pulled = false;
  for (const v of values.slice(0, 15)) {
    await pick.selectOption(v);
    if (await fan.locator('#fan-lever').count()) {
      pulled = true;
      break;
    }
  }
  expect(pulled, 'a shipment with a lever open').toBe(true);
  await fan.locator('#fan-lever').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('fan-lever-label')).not.toContainText('No lever');
  await expect(page.getByTestId('fan-summary')).toContainText('With the lever', { timeout: 60_000 });
  await expect(fan).toContainText('(assumed, as in the ops room)');
  await expect(fan.getByRole('table', { name: 'Futures fan as a table' })).toContainText('with the lever');

  // the risk cascade, under Network → Risk & resilience
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('tab', { name: 'Risk & resilience' }).or(main.getByRole('button', { name: 'Risk & resilience' })).first().click();
  const cas = main.getByLabel('Risk cascade', { exact: true });
  await expect(cas).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('cascade-summary')).toContainText(/Day 0: .* is lost; \d+ shipments in flight pass through it\./);
  await page.setViewportSize({ width: 390, height: 844 });
  await namesApart(app); // as first drawn, 3D where the browser can
  await drawnOrFlat(app, 'risk-cascade', 'Risk cascade, flat view');
  await namesApart(app);
  await page.setViewportSize({ width: 1440, height: 1000 });
  // the scrubber: with ten days of assumed cover and seventeen to recover, exposed nodes run out on day 10
  await cas.locator('#cascade-day').fill('10');
  await expect(page.getByTestId('cascade-day')).toContainText('day 10 of 17');
  await expect(page.getByTestId('cascade-summary')).toContainText(/\d+ of \d+ exposed nodes and clients have run out/);
  await expect(cas.getByRole('list', { name: 'Nodes run out' }).getByRole('listitem').first()).toBeVisible();
  await cas.getByRole('button', { name: 'day 17: recovered' }).click();
  await expect(page.getByTestId('cascade-summary')).toContainText('is back to normal');
  await cas.getByText('The cascade as a table').click();
  await expect(cas.getByRole('table', { name: 'Risk cascade as a table' })).toContainText('back to normal');
  expect(app.errors).toEqual([]);
});

test('reduced motion: the fan is a still frame', async ({ browser, site }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const app = await prepare(page, site.url + 'index.html');
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'twin'));
  const fan = page.locator('main').getByLabel('Futures fan', { exact: true });
  await expect(fan).toBeVisible({ timeout: 90_000 });
  const frame = page.getByTestId('futures-fan');
  await expect(frame).toHaveAttribute('data-mode', /^(3d-webgpu|3d-webgl|unavailable)$/, { timeout: 30_000 });
  if ((await frame.getAttribute('data-mode'))?.startsWith('3d')) await expect(page.getByTestId('futures-fan-drawn')).toContainText('reduced motion: a still frame');
  // the cascade's play button is not offered; the scrubber is
  await page.evaluate(() => (location.hash = 'network'));
  await page.locator('main').getByRole('tab', { name: 'Risk & resilience' }).or(page.locator('main').getByRole('button', { name: 'Risk & resilience' })).first().click();
  const cas = page.locator('main').getByLabel('Risk cascade', { exact: true });
  await expect(cas).toBeVisible({ timeout: 30_000 });
  await expect(cas.getByRole('button', { name: 'Play' })).toHaveCount(0);
  await expect(cas.locator('#cascade-day')).toBeVisible();
  expect(app.errors).toEqual([]);
  await ctx.close();
});

test('supply plan surface: gaps as peaks with their range and options', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Demand planning', exact: true }).click();
  const demand = page.getByLabel('Demand planning', { exact: true });
  await expect(demand.getByLabel('Sales history', { exact: true })).toBeVisible({ timeout: 30_000 });
  await demand.getByRole('button', { name: 'Add practice sales history' }).click();
  await expect(page.getByTestId('demand-msg')).toContainText('practice sales rows (simulated)', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Supply planning', exact: true }).click();
  const view = page.getByLabel('Supply planning', { exact: true });
  await view.getByRole('button', { name: 'Add practice supply sources' }).click();
  await expect(page.getByTestId('supply-msg')).toContainText('practice supply sources (simulated)', { timeout: 30_000 });

  const sec = page.getByLabel('Capacity against demand surface', { exact: true });
  await expect(sec).toBeVisible();
  await expect(sec).toContainText('Simulated');
  await expect(page.getByTestId('surface-summary')).toContainText(/\d+ site-months short, [\d,]+ units in all \([\d,]+–[\d,]+\)/);
  // the practice sites have no dock or carrier capacity on record, so the tiles show units required
  await expect(page.getByTestId('surface-summary')).toContainText('the tiles show units required');
  await expect(sec.getByRole('group', { name: 'Colour the tiles by' }).getByRole('button', { name: 'Load' })).toBeDisabled();
  await drawnOrFlat(app, 'supply-surface', 'Capacity against demand, flat view');
  await sec.getByText('The peaks as a list').click();
  const peaks = sec.getByRole('list', { name: 'Gaps on the surface' }).getByRole('listitem');
  await expect(peaks.first()).toContainText(/Short [\d,]+ units \([\d,]+–[\d,]+\), supplier/);
  await expect(peaks.first()).toContainText('Options:');
  await expect(peaks.first()).toContainText('est. ₹');
  expect(app.errors).toEqual([]);
});

// #1033: a supplier from the supplier map as the node lost, with its order lines, sites and client
test('risk cascade: a supplier can be the node lost', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: /^Risk & resilience/ }).click();
  const cas = page.locator('main').getByLabel('Risk cascade', { exact: true });
  await expect(cas).toContainText('No supplier can be lost here yet', { timeout: 30_000 });
  await page.getByRole('button', { name: /^Supplier risk/ }).click();
  await page.getByLabel('Supplier risk').getByRole('button', { name: 'Use a sample supplier map' }).click();
  await expect(page.getByTestId('supply-risk').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Risk & resilience/ }).click();
  const pick = cas.getByLabel('Node lost in the cascade');
  const value = await pick.locator('option', { hasText: 'Sample raw material mill (tier 3)' }).getAttribute('value');
  await pick.selectOption(value!);
  await expect(page.getByTestId('cascade-supplier-note')).toContainText('the assumed cover is not used here');
  await expect(page.getByTestId('cascade-summary')).toContainText(/Sample raw material mill \(tier 3\) is lost; \d+ order lines? not yet handed over depends? on it\./);
  await cas.getByText('The cascade as a table').click();
  const table = cas.getByRole('table', { name: 'Risk cascade as a table' });
  await expect(table).toContainText('Supplier: Sample component maker (tier 2)');
  await expect(table).toContainText('Client: ');
  await expect(table).not.toContainText('assumption');
  await cas.getByText(/^The \d+ order lines? behind this supplier/).click();
  await expect(cas.getByRole('table', { name: 'Order lines behind the supplier' }).getByRole('row').nth(1)).toContainText(/not recorded|\d days/);
  await cas.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/cascade-supplier.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await cas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'test-results/cascade-supplier-390.png' });
  expect(app.errors).toEqual([]);
});
