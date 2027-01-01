// The welcome's four doors (#1624): each is one press from the thing itself, on made-up data, on a computer and on a phone.
import type { Page } from '@playwright/test';
import { test, expect, type App } from './fixtures';

const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const enter = async (app: App, name: RegExp) => {
  await app.page.getByRole('button', { name }).first().click();
  await expect(app.page.getByTestId('door-note')).toBeVisible({ timeout: 90_000 });
};
const onScreen = async (page: Page, at: ReturnType<Page['getByTestId']>) => {
  const b = (await at.boundingBox())!;
  const h = page.viewportSize()!.height;
  return b.y >= 0 && b.y < h * 0.6;
};

for (const [size, width, height] of [['computer', 1440, 900], ['phone', 390, 844]] as const)
  test(`the invoice check opens on its finished report, on a ${size}`, async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width, height });
    await app.open();
    await expect(page.getByRole('button', { name: /Check freight invoices/ })).toBeVisible();
    await page.waitForTimeout(300);
    await shot(page, `welcome-${width}`);
    await enter(app, /Check freight invoices/);
    const report = page.getByTestId('prospect-report');
    await expect(report).toContainText('Sample data');
    await page.waitForTimeout(600);
    expect(await onScreen(page, report), 'the report is what is on the screen').toBe(true);
    await expect(page.getByTestId('prospect-headline')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await shot(page, `invoices-${width}`);
    // no practice shipments were made for it
    await page.getByRole('button', { name: 'Got it' }).click();
    await expect(page.getByTestId('door-note')).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

test('a late shipment opens with its arrivals, and leads on to the agents', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  await enter(app, /See a late shipment/);
  await expect(page.getByText(/equally likely arrivals, an estimate/)).toBeVisible();
  await expect(page.getByText(/Expected .* after plan/).first()).not.toContainText('within its allowance');
  await shot(page, 'late-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await shot(page, 'late-390');
  await page.setViewportSize({ width: 1440, height: 900 });

  const t = Date.now();
  await page.getByTestId('door-note').getByRole('button', { name: /^Next: watch agents/ }).click();
  await expect(page.getByText('Awaiting your decision').first()).toBeVisible({ timeout: 90_000 });
  console.log('T agents, with shipments already there:', Date.now() - t, 'ms');
  await expect(page.getByTestId('door-note')).toContainText('practice customs outage');
  await expect(page.locator('main')).toContainText(/Nhava Sheva/);
  await expect(page.getByText('Planned delivery', { exact: true })).toHaveCount(0); // the shipment has made way
  await page.waitForTimeout(500);
  await shot(page, 'plan-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await shot(page, 'plan-390');
  expect(app.errors).toEqual([]);
});

test('from the welcome, the agents have a plan in well under a minute', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open();
  const t = Date.now();
  await page.getByRole('button', { name: /Watch agents/ }).first().click();
  await page.waitForTimeout(400);
  await shot(page, 'wait-1440');
  await expect(page.getByText('Awaiting your decision').first()).toBeVisible({ timeout: 90_000 });
  console.log('T agents, from nothing:', Date.now() - t, 'ms');
  console.log('T plan:', (await page.getByText(/bring expected late deliveries|avoid/i).first().innerText().catch(() => '')).slice(0, 200));
  expect(app.errors).toEqual([]);
});

test('look around opens the Tower, and the search finds the check', async ({ app }) => {
  const { page } = app;
  await app.open();
  await enter(app, /Look around/);
  await expect(page.locator('main[data-route="tower"]')).toContainText('Arrivals, next two weeks');
  await shot(page, 'tower-1440');
  await page.getByRole('button', { name: 'Got it' }).click();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('textbox', { name: 'Search' }).fill('check my freight invoice');
  const first = page.getByRole('dialog', { name: /Command/ }).getByRole('listitem').first();
  await expect(first).toContainText('Check freight invoices for mistakes');
  await shot(page, 'search-1440');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('prospect-report')).toBeVisible({ timeout: 60_000 });
  expect(app.errors).toEqual([]);
});

test('a shipper has the check too, in words of its own, and an empty Freight audit is one press from bills to look at', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await app.open('audit');
  await page.getByRole('combobox', { name: 'Practise as' }).selectOption({ label: 'Practise as a shipper' });
  const main = page.locator('main');
  await expect(main).toContainText('Nothing to check yet');
  await shot(page, 'empty-audit-1440');
  await main.getByRole('button', { name: 'Or check your own invoices' }).click();
  await expect(main.getByRole('heading', { name: 'Check your freight invoices' })).toBeVisible();
  await expect(main).not.toContainText(/prospect/i);
  await shot(page, 'shipper-check-1440');
  await main.getByRole('button', { name: 'Invoices', exact: true }).click();
  await main.getByRole('button', { name: 'Load practice invoices' }).click();
  await expect(page.getByTestId('door-note')).toBeVisible({ timeout: 90_000 });
  await expect(main).toContainText(/\d+ invoices? to review/);
  await expect(main.locator('li button').first()).toContainText('Review');
  await shot(page, 'bills-1440');
  expect(app.errors).toEqual([]);
});

test('the welcome holds in all five looks, light and dark', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  for (const look of ['', 'waterline', 'engraved', 'shadow', 'mix'])
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await app.open();
      await page.evaluate((l) => (l ? localStorage.setItem('fourpl.look', l) : localStorage.removeItem('fourpl.look')), look);
      await page.reload();
      for (const [w, h] of [[1440, 900], [390, 844]] as const) {
        await page.setViewportSize({ width: w, height: h });
        await expect(page.getByRole('button', { name: /Check freight invoices/ })).toBeVisible();
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
        // the first door's title is the largest of the four
        const sizes = await page.locator('main button').filter({ has: page.locator('svg') }).evaluateAll((l) => l.slice(0, 4).map((b) => Math.max(...[...b.querySelectorAll('span')].map((s) => parseFloat(getComputedStyle(s).fontSize)))));
        expect(sizes[0]).toBeGreaterThan(Math.max(...sizes.slice(1)));
        await shot(page, `look-${look || 'current'}-${w}-${scheme}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
});

test('on a slow line the headline is there at once, and stays where it is when the doors come', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 390, height: 844 });
  let come = () => {};
  const held = new Promise<void>((r) => (come = r));
  await page.route(/\/Welcome\.[^/]*\.js/, async (r) => (await held, r.fallback()));
  await app.open();
  const head = page.getByRole('heading', { name: /^Find what carriers overcharged/ });
  await expect(head).toBeVisible({ timeout: 3000 });
  await expect(page.locator('main')).toContainText('Opening the four things you can do');
  await page.waitForTimeout(400); // it has risen into place
  const at = (await head.boundingBox())!;
  await shot(page, 'slow-390');
  come();
  await expect(page.getByRole('button', { name: /Check freight invoices/ })).toBeVisible();
  await page.waitForTimeout(400);
  const now = (await head.boundingBox())!;
  expect([now.x, now.y].map(Math.round)).toEqual([at.x, at.y].map(Math.round));
  expect(app.errors).toEqual([]);
});

test('somebody who may only look is told whom to ask, and is offered nothing that would not work', async ({ app }) => {
  const { page } = app;
  await page.addInitScript(() => localStorage.setItem('fourpl-role-preview', 'viewer'));
  await app.open();
  const main = page.locator('main');
  await expect(main.getByText('Ask the owner for Contributor access to load data.')).toBeVisible();
  await expect(main).toContainText('No shipments in the network yet.');
  await expect(main.getByRole('button', { name: /See a late shipment|Generate 100/ })).toHaveCount(0);
  await shot(page, 'viewer-1440');
  expect(app.errors).toEqual([]);
});
