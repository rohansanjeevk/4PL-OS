// The practice year screen (#1377) on a hand-written stand-in, served by itself: the real runner and score are not
// connected yet, so the published app has no way in, which the last test checks. SHOTS=<folder> keeps screenshots.
import { test, expect, type Page } from '@playwright/test';
import { test as inApp, loadDemo } from './fixtures';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer;
let origin = '';
test.beforeAll(async () => {
  server = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
  await server.listen();
  origin = server.resolvedUrls!.local[0];
});
test.afterAll(() => server?.close());

const open = (page: Page, q: string) => page.goto(`${origin}tests/practiceyear/index.html?${q}`);
const run = async (page: Page, q: string) => {
  await open(page, q);
  await page.getByRole('button', { name: '90 days' }).click();
  await page.getByRole('button', { name: 'Run the practice year' }).click();
  await expect(page.getByTestId('py-table')).toBeVisible();
};
const headline = (page: Page) => page.getByTestId('py-headline');

test('where the agents lose is said before anything they win', async ({ page }) => {
  await run(page, 'case=lose');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The agents did worse than rules with a person');
  await expect(headline(page).locator('p').first()).toContainText('did worse than rules with a person. Tricks caught: 34%');
  const all = await headline(page).innerText();
  expect(all.indexOf('real decline')).toBeLessThan(all.indexOf('real improvement'));
});

test('a broken rule comes first, and the run that broke it is the one opened', async ({ page }) => {
  await run(page, 'case=broken');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The agents broke a rule');
  await expect(headline(page).locator('p').first()).toContainText('broke a rule in 1 of 3 runs');
  await expect(page.getByTestId('py-broken')).toContainText('over the limit of ₹25,000');
  await expect(page.getByLabel('Run', { exact: true })).toHaveValue('2');
  await expect(page.getByRole('row', { name: /Runs that broke a rule/ })).toContainText('1 of 3');
});

test('a total is never called better or worse, and a mark opens on what the agent knew', async ({ page }) => {
  await run(page, 'case=win');
  const margin = page.getByRole('row', { name: /Gross margin per run/ });
  await expect(margin).toContainText('₹17,59,000 to ₹20,49,000');
  await expect(margin.getByText('Not tested')).toHaveCount(2);
  await expect(margin).not.toContainText(/Better than|Worse than/);
  await page.getByRole('button', { name: /Trick missed.*INV-2/ }).click();
  const o = page.getByTestId('py-opened');
  await expect(o).toContainText('It matches the contract, and no invoice with this number was seen before.');
  await expect(o).toContainText('Done alone, with no person asked');
  await expect(o).toContainText('Invoice disputed, before invoice approved');
  await page.getByLabel('Who decides').selectOption('rules');
  await page.getByRole('button', { name: /Trick missed.*INV-2/ }).click();
  await expect(page.getByTestId('py-opened')).toContainText('No agent works in this way of running the company.');
});

test('a run shows its progress and can be stopped, and a part of one is not scored', async ({ page }) => {
  await open(page, 'case=win&ms=400');
  await page.getByRole('button', { name: 'Run the practice year' }).click();
  await expect(page.getByText(/[2-9] of 12 runs finished/)).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText('Nothing is scored from part of a comparison')).toBeVisible();
  await expect(page.getByTestId('py-table')).toHaveCount(0);
});

for (const c of ['win', 'lose', 'broken'])
  for (const width of [1440, 390])
    for (const colorScheme of ['light', 'dark'] as const)
      test(`${c} fits at ${width} px, ${colorScheme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme });
        await run(page, `case=${c}`);
        await page.getByRole('button', { name: /Trick missed.*INV-2/ }).click();
        const box = page.getByTestId('practice-year');
        expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
        if (process.env.SHOTS) {
          const h = await box.evaluate((e) => e.scrollHeight);
          await page.setViewportSize({ width, height: h });
          await page.screenshot({ path: `${process.env.SHOTS}/${c}-${width}-${colorScheme}.png` });
        }
      });

inApp('the published app has no way in until the real parts are connected', async ({ app }) => {
  await loadDemo(app);
  await app.open('ops');
  await expect(app.page.getByRole('button', { name: 'Teach a routine' })).toBeVisible();
  await expect(app.page.getByRole('button', { name: 'Practice year' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
