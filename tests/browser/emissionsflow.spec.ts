// Emissions and network flows (#1079): emissions open level by level and account for the headline, levers picked on the
// cost curve move the pathway without recording anything until a person says so, and the origin to destination matrix.
import { test, expect, loadDemo, WITH_3D } from './fixtures';

test.use(WITH_3D);

test('emissions open by client, mode and lane; levers are tried, then recorded', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Emissions', exact: true }).click();

  const flow = main.getByTestId('emissions-flow');
  await expect(flow).toContainText('Simulated shipments');
  const headline = /About ([\d.,]+ (?:t|kg)) CO2e/.exec(await main.getByRole('heading', { level: 1 }).innerText())![1];
  const clients = flow.getByRole('group', { name: 'Clients', exact: true });
  await expect(flow).toContainText(`All ${headline} are estimated`);

  // another client opens its own modes; the keyboard does the same as the mouse
  const second = clients.getByRole('button').nth(1);
  const name = (await second.getAttribute('aria-label'))!.split(':')[0];
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(flow.getByRole('group', { name: `${name}, by mode` })).toBeVisible();
  await flow.getByRole('group', { name: /, by lane$/ }).getByRole('button').first().click();
  const list = flow.getByTestId('emissions-flow-ships');
  await expect(list).toContainText('heaviest shipments on this leg');

  // the table is not drawn until asked for (#1472 render cap), then has the same facts and total
  await expect(flow.getByRole('table', { name: /Emissions by client, mode and lane, estimated/ })).toHaveCount(0);
  await flow.getByRole('button', { name: 'Every block as a table' }).click();
  await expect(flow.getByRole('table', { name: /Emissions by client, mode and lane, estimated/ }).locator('tbody tr').last()).toContainText(headline);

  // on a phone one level shows at a time, with the way back above it
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(flow.getByRole('navigation', { name: 'Emissions path' })).toBeVisible();
  await flow.getByRole('button', { name: 'All clients' }).click();
  await expect(clients).toBeVisible();
  await expect(flow.getByRole('group', { name: /by mode|by lane/ })).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });

  // a try-out moves the pathway and records nothing
  const curve = main.getByTestId('decarbon-curve');
  const pathway = curve.getByRole('img', { name: /^Pathway: allowed tonnes a year/ });
  const before = await pathway.getAttribute('aria-label');
  const lever = curve.getByRole('button', { name: 'Try Alternative fuels' });
  await lever.click();
  await expect(lever).toHaveAttribute('aria-pressed', 'true');
  await expect(pathway).not.toHaveAttribute('aria-label', before!);
  await expect(curve).toContainText('nothing is recorded yet');
  const tick = curve.getByRole('checkbox', { name: 'Choose Alternative fuels' });
  await expect(tick).not.toBeChecked();
  await curve.getByRole('button', { name: 'Record these levers' }).click();
  await expect(tick).toBeChecked();
  await expect(curve).toContainText('This is the recorded plan');
  expect(app.errors).toEqual([]);
});

test('origin to destination: the matrix adds up and opens a flow', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  await page.getByRole('button', { name: 'Origin to destination' }).click();
  const od = page.getByTestId('od-matrix');
  await expect(od).toContainText('Simulated shipments');
  const cells = od.getByRole('table').locator('button');
  const counts = (await cells.allInnerTexts()).map(Number);
  const total = Number(/([\d,]+) shipments, each counted once/.exec(await od.innerText())![1].replace(/,/g, ''));
  expect(counts.reduce((a, b) => a + b, 0)).toBe(total);
  const from = /^(.+) to /.exec((await cells.first().getAttribute('aria-label'))!)![1];
  await cells.first().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const flow = od.getByTestId('od-flow');
  await expect(flow.getByRole('heading', { level: 3 })).toContainText(from);
  await expect(flow).toContainText('Between sites');
  await flow.getByRole('button', { name: /^Open all \d+/ }).click();
  await expect(page).toHaveURL(/#shipments/);
  expect(app.errors).toEqual([]);
});

test('one carrier figure: measured and estimated stand apart, and their sum is nowhere', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'analytics'));
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Emissions', exact: true }).click();
  const form = main.locator('details').filter({ hasText: 'Emission factors ·' });
  await form.locator('summary').click();
  await form.getByLabel('Figure from').selectOption('TCI');
  for (const [name, value] of [['grams', '480'], ['source', 'Practice sheet row 1'], ['version', '1'], ['month', '2026-11']]) await form.locator(`input[name=${name}]`).fill(value);
  await form.locator('form button').last().click();
  const title = main.getByRole('heading', { level: 1 });
  await expect(title).toContainText(/About [\d.]+ t estimated and [\d.]+ t measured CO2e/);
  const sum = async (text: string) => {
    const [, e, m] = /([\d.]+) t estimated and ([\d.]+) t measured/.exec(text)!;
    return [-0.1, 0, 0.1].map((d) => (Number(e) + Number(m) + d).toFixed(1));
  };
  const sums = await sum(await title.innerText());
  // the BRSR line is the exception: its form asks for one total, and it gives the parts beside it
  const text = (await main.innerText()).replace(await main.getByTestId('brsr-summary').innerText(), '');
  for (const x of sums) expect(text, `the sum ${x} t`).not.toMatch(new RegExp(`(^|[^\\d.])${x.replace(/[^\d]/g, '\\$&')} t`));
  await main.getByLabel('Financial year').selectOption({ index: 0 }); // the year running now holds the practice deliveries
  await expect(main.getByTestId('brsr-summary')).toContainText(/t estimated, [\d.]+ t measured/);
  await expect(main.getByTestId('emissions-flow').getByRole('button', { name: /^Measured/ })).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('a matrix cell selects its lanes on the lanes map', async ({ app, page }) => {
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Lanes map', exact: true }).click();
  await page.getByRole('button', { name: 'Origin to destination' }).click();
  const od = page.getByTestId('od-matrix');
  const cell = od.getByRole('table').getByRole('button', { name: /^India to Germany/ });
  await cell.click();
  await od.getByRole('button', { name: 'Show on the map' }).click();
  const map = page.getByTestId('lane-map');
  await expect(map).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  const keys = (await map.getAttribute('data-selected'))!.split(',').filter(Boolean);
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.some((k) => k.endsWith('|ocean') || k.endsWith('|air'))).toBe(true);
  const chosen = page.getByTestId('lanemap-selection');
  await expect(chosen).toContainText('India to Germany');
  const lanes = page.getByRole('table', { name: 'Lanes' }).locator('tbody tr');
  await expect(lanes).toHaveCount(keys.length);
  // the pick is still there on the way back, and "Show every lane" lets it go
  await page.getByRole('button', { name: 'Origin to destination' }).click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'On the map', exact: true }).click();
  await chosen.getByRole('button', { name: 'Show every lane' }).click();
  await expect(chosen).toHaveCount(0);
  await expect.poll(() => lanes.count()).toBeGreaterThan(keys.length);
  expect(app.errors).toEqual([]);
});
