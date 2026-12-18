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
  expect(site.requests.some((r) => r.endsWith('vendor/tesseract/tesseract-core-simd-lstm.js')), 'the SIMD Tesseract core loader served from the folder').toBe(true);
  // its WebAssembly as a binary file beside it (#336), not base64 inside the script
  expect(site.requests.some((r) => r.endsWith('vendor/tesseract/tesseract-core-simd-lstm.wasm')), 'the SIMD Tesseract core WebAssembly served from the folder').toBe(true);
  // only the SIMD core ships (#355)
  expect(site.requests.filter((r) => /tesseract-core-lstm/.test(r)), 'no request for the non-SIMD core').toEqual([]);
  const hosts = app.outside.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => !ALLOWED_HOSTS.includes(h)), 'no outside host besides the allowed ones').toEqual([]);
  expect(app.errors).toEqual([]);
});

// A browser without WebAssembly SIMD (#355): only the SIMD OCR core ships, to keep the folder under the 64 MiB publish
// limit. Faked by making WebAssembly.validate refuse the SIMD probe that docscan.ts checks. A photo then gives a plain
// message and an empty reading to fill in by hand; a PDF with a text layer still reads; no OCR file is fetched.
test('without WebAssembly SIMD, a photo asks for the details by hand and a text PDF still reads', async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  await page.addInitScript(() => {
    const validate = WebAssembly.validate.bind(WebAssembly);
    // the probe is a 31-byte module using a SIMD instruction (prefix 0xfd)
    WebAssembly.validate = (b: BufferSource) => {
      const u = b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      return u.byteLength === 31 && u.includes(0xfd) ? false : validate(b);
    };
  });
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Read a document', exact: true }).click();
  await main.getByRole('button', { name: 'Sample proof of delivery (photo)' }).click();
  await expect(main).toContainText('Reading scanned documents needs a newer browser; enter the details by hand.');
  const fields = main.getByRole('region', { name: 'Fields read' });
  await expect(fields).toContainText('Nothing was read from this file');
  // manual entry: choose the kind, type a value from the document, confirm
  await fields.getByLabel('Kind of document').selectOption('POD');
  await fields.getByLabel('Enter Received by').fill('R. Sharma');
  await fields.getByLabel('Enter Received by').press('Enter');
  await expect(fields.getByLabel('Value of Received by')).toHaveValue('R. Sharma');
  await expect(fields).toContainText('entered by you');
  await fields.getByRole('button', { name: 'Confirm and send to the inbox' }).click();
  await expect(main).toContainText('Proof of delivery · sample-proof-of-delivery');

  // a PDF with a text layer needs no OCR
  await main.getByRole('button', { name: 'Read a document', exact: true }).click();
  await main.getByRole('button', { name: 'Sample carrier invoice (PDF)' }).click();
  await expect(fields).toContainText('from the PDF’s text', { timeout: 60_000 });
  await expect(fields.getByLabel('Value of Invoice total')).toHaveValue('2352.50');

  expect(requested.filter((r) => /vendor\/tesseract\//.test(r)), 'no OCR file fetched').toEqual([]);
  expect(app.outside.map((u) => new URL(u).hostname).filter((h) => !ALLOWED_HOSTS.includes(h)), 'no outside host besides the allowed ones').toEqual([]);
  expect(app.errors).toEqual([]);
});
