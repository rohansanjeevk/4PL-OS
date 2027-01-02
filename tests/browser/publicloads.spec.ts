// The public pages, /check and /late, when a file they load on demand does not arrive (#2297): the rest of the page stays, it is said in
// plain words, and "Try again" works without a reload. A person's chosen files are still there. Built and served as they ship.
import { test, expect, type Page } from '@playwright/test';
import { checkSite } from './_checksite';

const shots = process.env.SHOTS;
const sites: Record<string, { url: string; stop: () => void }> = {};
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(240_000);
  for (const name of ['check', 'late'] as const) sites[name] = await checkSite(name);
});
test.afterAll(() => Object.values(sites).forEach((s) => s.stop()));

/** Opens a page with the files `re` matches blocked until `allow` is called. */
async function open(page: Page, name: string, re: RegExp) {
  let blocked = true;
  let asked = 0;
  await page.route(re, (r) => (asked++, blocked ? r.abort() : r.continue()));
  await page.goto(sites[name].url);
  await page.evaluate(() => void ((window as unknown as { same: boolean }).same = true));
  return { allow: () => void (blocked = false), asked: () => asked, same: () => page.evaluate(() => (window as unknown as { same?: boolean }).same === true) };
}
const failed = (page: Page) => page.getByTestId('load-failed');
const again = (page: Page) => failed(page).getByRole('button', { name: 'Try again' });

const PAGES = [
  { name: 'check', file: /\/InvoiceCheck-[^/]*\.js/, h1: 'Some of these lines are wrong.', input: 'Carrier invoices file' },
  { name: 'late', file: /\/LateCheck-[^/]*\.js/, h1: 'Which shipments came late?', input: 'Shipment list file' },
];
for (const { name, file, h1, input } of PAGES)
  test(`/${name}: the check did not load, and is there after Try again`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const net = await open(page, name, file);
    await expect(failed(page)).toContainText('The check did not load.');
    await expect(failed(page)).toContainText('If it still does not load, reload the page.');
    // the rest of the page stays
    await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Stuck? Write to Rohan' })).toBeVisible();
    await expect(page.getByLabel(input)).toHaveCount(0);
    expect(await page.evaluate(() => scrollY), 'a visitor at the top is not moved').toBe(0);
    await page.waitForTimeout(800);
    const before = net.asked();
    expect(before, 'it does not keep asking by itself').toBeLessThanOrEqual(2);
    // still gone: said again
    await again(page).click();
    await expect.poll(net.asked).toBeGreaterThan(before);
    await expect(failed(page)).toBeVisible();
    if (shots)
      for (const scheme of ['light', 'dark'] as const)
        for (const [w, h] of [[390, 844], [1440, 900]]) {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize({ width: w, height: h });
          await failed(page).evaluate((e) => e.scrollIntoView({ block: 'center' }));
          await page.screenshot({ path: `${shots}/${name}-${scheme}-${w}.png` });
        }
    net.allow();
    await again(page).click();
    await expect(page.getByLabel(input)).toBeAttached();
    await expect(failed(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-labelledby')), 'the focus is on the check').toBe('own');
    expect(await net.same(), 'the page was not reloaded').toBe(true);
  });

for (const { name, file } of PAGES)
  test(`/${name}: asking for the made-up report asks for the check again`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const net = await open(page, name, file);
    await expect(failed(page)).toBeVisible();
    if (name === 'check') await page.getByRole('button', { name: 'Show me' }).click();
    const sample = page.getByRole('button', { name: /^See a full (made-up )?report$/ });
    await sample.click();
    // it did not load this time either: what happened is brought to the person who pressed
    await expect(failed(page)).toBeInViewport({ ratio: 1 });
    await expect(failed(page)).toBeFocused();
    net.allow();
    await sample.click();
    await expect(page.getByTestId(name === 'check' ? 'prospect-report' : 'list-report')).toContainText(/made.up/i, { timeout: 30_000 });
    await expect(failed(page)).toHaveCount(0);
    expect(await net.same()).toBe(true);
  });

test('/check: the review of a PDF did not load, and the chosen files are still there after Try again', async ({ page }) => {
  test.setTimeout(120_000);
  const { samplePdfInvoices } = await import('../../src/kernel/prospectpdfsample');
  const pdf = samplePdfInvoices(Date.UTC(2026, 11, 20))[0];
  const net = await open(page, 'check', /\/ProspectPdf-[^/]*\.js/);
  await page.getByLabel('Carrier invoices file').setInputFiles({ name: 'mine.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.bytes) });
  await expect(failed(page)).toContainText('The page that shows what was read from your PDFs did not load.', { timeout: 60_000 });
  await expect(failed(page)).toContainText('Your files are still here.');
  await expect(page.getByRole('heading', { name: 'Check your own invoices' })).toBeVisible();
  if (shots) await failed(page).evaluate((e) => e.scrollIntoView({ block: 'center' })).then(() => page.screenshot({ path: `${shots}/pdf.png` }));
  net.allow();
  await again(page).click();
  const confirm = page.getByRole('button', { name: /^Confirm [1-9]/ });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('#step-1')).toContainText('mine.pdf');
  await confirm.click();
  await expect(page.getByTestId('understood-1')).toContainText(/^1 invoice from 1 carrier/);
  expect(await net.same()).toBe(true);
});

test('/check: when the PDF reader does not load it says so, and does not blame the PDF', async ({ page }) => {
  test.setTimeout(120_000);
  const { samplePdfInvoices } = await import('../../src/kernel/prospectpdfsample');
  const pdf = samplePdfInvoices(Date.UTC(2026, 11, 20))[0];
  const mine = { name: 'mine.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.bytes) };
  const net = await open(page, 'check', /\/vendor\/pdfjs\/pdf\.min\.mjs/);
  await page.getByLabel('Carrier invoices file').setInputFiles(mine);
  await expect(page.getByText('The PDF reader could not start. Check the connection and try again')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('body')).not.toContainText('This PDF could not be read');
  net.allow();
  await page.getByLabel('Carrier invoices file').setInputFiles(mine);
  await expect(page.getByRole('button', { name: /^Confirm [1-9]/ })).toBeVisible({ timeout: 30_000 });
  expect(await net.same()).toBe(true);
});

test('/late: a file the check itself needs did not arrive, and Try again brings it', async ({ page }) => {
  const net = await open(page, 'late', /\/xlsx-[^/]*\.js/);
  await expect(failed(page)).toBeVisible();
  net.allow();
  await again(page).click();
  await expect(page.getByLabel('Shipment list file')).toBeAttached();
  await expect(failed(page)).toHaveCount(0);
  expect(await net.same()).toBe(true);
});

for (const { name, h1 } of PAGES)
  test(`/${name}: when the page itself does not start, it says what to do`, async ({ page }) => {
    const words = page.getByText('This page is still loading. If nothing appears, check your connection and reload the page.');
    const net = await open(page, name, new RegExp(`/${name}-[^/]*\\.js`));
    await expect(words, 'not in the first seconds').toBeHidden();
    await expect(words).toBeVisible({ timeout: 15_000 });
    if (shots) await page.screenshot({ path: `${shots}/slow-${name}.png` });
    net.allow();
    await page.getByRole('link', { name: 'reload the page' }).click();
    await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
    await expect(words).toHaveCount(0);
  });
