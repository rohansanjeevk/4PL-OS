// The bulk approval leaves out an invoice whose lines do not come to its total (#1423). Rules: tests/logic/totalgaptest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('approving the clean invoices skips one whose total is above its lines', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await page.getByRole('button', { name: 'Clean', exact: true }).click();
  const bulk = page.getByRole('button', { name: /^Approve \d+ clean$/ });
  await expect(bulk).toHaveText(/Approve [1-9]\d* clean/, { timeout: 30_000 });
  const clean = Number(/\d+/.exec((await bulk.textContent())!)![0]);
  const number = (await page.locator('main li button .mono').first().textContent())!;
  // the carrier's paper said 5,000 more than its lines. Changed as the page loads again, before the app starts: the open
  // app saves what it holds a moment after each change and once more as it closes, over anything written here (#879)
  await page.addInitScript((no) => {
    if (window !== window.top) return;
    const KEY = 'fourpl-os-local-v1';
    const store = JSON.parse(localStorage.getItem(KEY)!);
    for (const d of Object.values(store) as { event?: any; events?: any[] }[]) for (const e of d.event ? [d.event] : (d.events ?? [])) if (e.type === 'INVOICE_RECEIVED' && e.invoice.number === no) e.invoice.total += 5000;
    localStorage.setItem(KEY, JSON.stringify(store));
  }, number);
  await page.reload();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await expect(bulk).toHaveText(`Approve ${clean - 1} clean`, { timeout: 30_000 });
  await bulk.click();
  await expect(bulk).toHaveText('Approve 0 clean', { timeout: 60_000 });
  await page.getByRole('button', { name: 'To review', exact: true }).click();
  await page.locator('main li button').filter({ hasText: number }).click();
  await expect(page.locator('main')).toContainText('more than the lines');
  await expect(page.locator('main')).toContainText('Ask the carrier which is right');
  await page.screenshot({ path: test.info().outputPath('total-1440.png') });
  expect(app.errors).toEqual([]);
});
