// The Waterline's invoice scene (#1506): its words are the figures of the price steps under it, it is there in that look only,
// it says so when there is no agreed price, and a file that does not come leaves the invoice as it is in Current.
import { test, expect, loadDemo, type App } from './fixtures';

const invoices = async (app: App) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => { location.hash = 'audit'; });
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(main.getByRole('heading', { name: /invoices? to review/ })).toBeVisible({ timeout: 30_000 });
  return main;
};
const look = async (app: App, name: string) => {
  await app.page.locator('header').getByRole('button', { name: 'Look', exact: true }).click();
  await app.page.getByRole('menuitemradio', { name, exact: true }).click();
  await app.page.keyboard.press('Escape');
};

test('the scene says what the price steps say', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const main = await invoices(app);
  const over = main.getByRole('button', { name: /over contract/ });
  await over.first().click();
  const scene = page.getByTestId('water-invoice');
  await expect(page.getByTestId('price-steps')).toBeVisible();
  await expect(scene).toHaveCount(0); // Current
  await look(app, 'The Mix'); // where Freight audit is Engraved Ledger, with a scene of its own
  await expect(page.locator('html')).toHaveAttribute('data-look', 'mix');
  await expect(scene).toHaveCount(0);
  await look(app, 'The Waterline');
  await expect(scene.locator('svg')).toBeVisible();
  await expect(scene).toContainText('Simulated.');

  const num = (t: string) => Number(t.replace(/[^\d.-]/g, ''));
  let line = 0;
  let none = 0;
  for (let i = 0; i < (await over.count()); i++) {
    await over.nth(i).click();
    await expect(scene.locator('svg')).toBeVisible();
    const words = (await scene.locator('svg').getAttribute('aria-label'))!;
    const steps = page.getByTestId('price-steps').locator('li b');
    const [contract, billed] = [num(await steps.first().innerText()), num(await steps.last().innerText())];
    const said = (n: RegExp) => num(n.exec(words)![1]);
    expect(Math.abs(said(/^Billed ([^ ]+?)\. /) - billed), words).toBeLessThanOrEqual(0.5);
    if (/No agreed price/.test(words)) {
      none++;
      await expect(scene.locator('circle')).toHaveCount(0);
      continue;
    }
    line++;
    const agreed = said(/ Agreed ([^ ]+?)\. /);
    expect(Math.abs(agreed - contract), words).toBeLessThanOrEqual(0.5); // the steps leave out paise on rupees
    expect(said(/ ([^ ]+) over what was agreed/)).toBeCloseTo(said(/^Billed ([^ ]+?)\. /) - agreed, 2);
    await expect(scene.locator('circle')).toHaveCount(1);
  }
  expect(line, 'invoices with a load line').toBeGreaterThan(0);
  expect(none, 'a duplicate has none').toBeGreaterThan(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(app.errors).toEqual([]);
});

for (const how of ['fails', 'never comes'] as const)
  test(`an invoice opens without the scene when its file ${how}`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await page.addInitScript(() => localStorage.setItem('fourpl.look', 'waterline'));
    let asked = 0;
    await page.route(/\/WaterInvoice\.[^/]*\.js/, (route) => {
      asked++;
      return how === 'fails' ? route.abort() : undefined;
    });
    const main = await invoices(app);
    await main.getByRole('button', { name: /over contract/ }).first().click();
    await expect(page.getByTestId('price-steps')).toBeVisible();
    expect(asked, 'the file was asked for').toBeGreaterThan(0);
    await expect(page.getByTestId('invoice-space')).toHaveCount(0);
    await expect(page.getByTestId('water-invoice')).toHaveCount(0);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
  });

for (const width of [1440, 390])
  test(`the invoice does not move when the scene arrives, at ${width} px`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    const main = await invoices(app);
    let send = () => {};
    const held = new Promise<void>((r) => (send = r));
    await page.route(/\/WaterInvoice\.[^/]*\.js/, async (route) => {
      await held;
      await route.continue();
    });
    await main.getByRole('button', { name: /over contract/ }).first().click();
    await page.setViewportSize({ width, height: 900 });
    await look(app, 'The Waterline');
    await expect(page.getByTestId('invoice-space')).toBeVisible();
    const top = () => page.getByTestId('price-steps').evaluate((e) => Math.round(e.getBoundingClientRect().top));
    const before = await top();
    send();
    await expect(page.getByTestId('water-invoice').locator('svg')).toBeVisible();
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  });
