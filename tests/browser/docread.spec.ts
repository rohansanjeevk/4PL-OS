// Reading documents in the browser (#314): a sample proof-of-delivery photo is read by OCR and a sample freight
// invoice from its PDF text, both with the readers loaded from the artifact folder (never a CDN). Each field
// shows how sure it is; nothing is kept until a person confirms; the POD becomes a delivered milestone in the
// inbox and the invoice waits in freight audit.
import { test, expect, loadDemo } from './fixtures';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

test('a POD photo by OCR and an invoice PDF by its text, read by rules and confirmed', async ({ app, site }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Read a document', exact: true }).click();
  await expect(main).toContainText('Samples (sandbox only)');
  const staged = (await main.getByRole('button', { name: /^Inbox/ }).innerText()).match(/\((\d+)\)/)?.[1] ?? '0';

  // a phone photo of a proof of delivery: OCR
  await main.getByRole('button', { name: 'Sample proof of delivery (photo)' }).click();
  const fields = main.getByRole('region', { name: 'Fields read' });
  await expect(fields).toBeVisible({ timeout: 180_000 });
  await expect(fields).toContainText('by OCR, mean word confidence');
  await expect(fields).toContainText('sample, sandbox only');
  await expect(fields.getByLabel('Kind of document')).toHaveValue('POD');
  await expect(fields.getByLabel('Value of Received by')).toHaveValue(/Sharma/);
  await expect(fields.getByLabel('Value of Delivered at')).toHaveValue(/\d/);
  await expect(fields).toContainText(/\d+%/);
  await expect(fields).toContainText('Goes to the inbox as: Delivered');
  // nothing is kept before the person confirms
  expect((await main.getByRole('button', { name: /^Inbox/ }).innerText()).match(/\((\d+)\)/)?.[1] ?? '0').toBe(staged);
  await fields.getByRole('button', { name: 'Confirm and send to the inbox' }).click();
  await expect(main).toContainText('Proof of delivery · sample-proof-of-delivery');
  await expect(main.locator('table')).toContainText('Delivered');

  // a text PDF of a carrier invoice: PDF.js
  await main.getByRole('button', { name: 'Read a document', exact: true }).click();
  await main.getByRole('button', { name: 'Sample carrier invoice (PDF)' }).click();
  await expect(fields).toContainText('from the PDF’s text', { timeout: 60_000 });
  await expect(fields.getByLabel('Kind of document')).toHaveValue('INVOICE');
  await expect(fields).toContainText('Charge lines');
  await expect(fields.getByLabel('Value of Invoice total')).toHaveValue('2352.50');
  await fields.getByRole('button', { name: 'Confirm and send to the inbox' }).click();
  await expect(main).toContainText('freight audit', { ignoreCase: true });

  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await main.getByRole('button', { name: /^From documents \(\d+\)/ }).click();
  await page.getByRole('button', { name: /Carrier invoice · sample-freight-invoice/ }).click();
  // the person checks what the rules read before entering it: number, lines and the total
  await expect(page.getByText(/2,352\.50|2352\.50/).first()).toBeVisible();

  // the readers came from the folder
  for (const f of ['vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs', 'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js', 'vendor/tesseract/eng.traineddata.gz.wasm'])
    expect(site.requests.some((r) => r.endsWith(f)), `${f} served from the folder`).toBe(true);
  expect(site.requests.some((r) => /tesseract-core-(simd-)?lstm\.js$/.test(r)), 'a Tesseract core loader served from the folder').toBe(true);
  // its WebAssembly as a binary file beside it (#336), not base64 inside the script
  expect(site.requests.some((r) => /tesseract-core-(simd-)?lstm\.wasm$/.test(r)), 'a Tesseract core WebAssembly served from the folder').toBe(true);
  const hosts = app.outside.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => !ALLOWED_HOSTS.includes(h)), 'no outside host besides the allowed ones').toEqual([]);
  expect(app.errors).toEqual([]);
});
