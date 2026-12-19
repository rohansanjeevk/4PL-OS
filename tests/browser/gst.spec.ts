// GST on client invoices (#384): the team's GSTIN is set in Client billing, a bad client GSTIN is refused with a
// plain message, a client in another state is saved with its GSTIN, and the invoice drafted for that client
// shows IGST by SAC code with the place of supply, with an Excel export beside it.
import { test, expect, loadDemo } from './fixtures';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('GST split on a client invoice: GSTIN checks, place of supply and IGST', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await loadDemo(app);
  const main = page.locator('main');
  const billing = async () => {
    await page.evaluate(() => (location.hash = 'audit'));
    await main.getByRole('button', { name: /^Invoices/ }).click();
    await main.getByRole('button', { name: /^Client billing/ }).click();
  };

  // rates, and the team's GSTIN, in Client billing
  await page.evaluate(() => (location.hash = 'audit'));
  await main.getByRole('button', { name: /^Invoices/ }).click();
  await main.getByRole('button', { name: 'Publish rate cards from current market quotes' }).click();
  await expect(main.getByRole('button', { name: /^Rate cards \([1-9]/ })).toBeVisible();
  await main.getByRole('button', { name: /^Client billing/ }).click();
  await main.getByRole('button', { name: 'Use sample client rates' }).click();
  const settings = main.getByRole('region', { name: 'GST settings' });
  await settings.getByLabel('Team GSTIN').fill('27AAPFU0939F1ZV');
  await settings.getByRole('button', { name: 'Save GST settings' }).click();
  await expect(settings).toContainText('Saved. New invoices use these settings.');
  // the first client with something ready to invoice
  const ready = main.locator('tr', { has: page.getByRole('button', { name: /^Draft invoice \([1-9]\d*\)$/ }) }).first();
  await expect(ready).toBeVisible();
  const client = (await ready.locator('td').first().innerText()).trim();

  // that client's GST details, in Master data
  await page.evaluate(() => (location.hash = 'network'));
  await main.getByRole('button', { name: /^Master data/ }).click();
  await main.getByRole('row', { name: new RegExp(esc(client)) }).getByRole('button', { name: 'GST details' }).click();
  const form = main.getByRole('form', { name: 'GST details' });
  await form.getByLabel('GSTIN').fill('29AABCA5678P1ZX');
  await expect(form).toContainText('The last character does not match the rest of the GSTIN');
  await expect(form.getByRole('button', { name: 'Save GST details' })).toBeDisabled();
  await form.getByLabel('GSTIN').fill('29AABCA5678P1ZW');
  await form.getByRole('button', { name: 'Save GST details' }).click();
  await expect(main.getByRole('row', { name: new RegExp(esc(client)) })).toContainText('Karnataka');

  // the invoice: Maharashtra to Karnataka is inter-state, so IGST
  await billing();
  await main.getByRole('row', { name: new RegExp(esc(client)) }).getByRole('button', { name: /^Draft invoice \(\d+\)$/ }).click();
  await expect(main.getByTestId('gst-note')).toContainText('Place of supply Karnataka, from Maharashtra: IGST.');
  await expect(main.getByTestId('gst-note')).toContainText('29AABCA5678P1ZW');
  await expect(main.getByText(/SAC 99\d\d on ₹[\d,.]+: IGST at 18%/).first()).toBeVisible();
  await expect(main.getByRole('button', { name: 'Export to Excel' })).toBeVisible();
  expect(app.errors).toEqual([]);
});
