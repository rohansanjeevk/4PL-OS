// Small models on the page (#315). Search by meaning: a search that shares no word with anything finds nothing by
// keywords, then finds items by meaning once the sentence model is loaded, from the artifact folder only, never a
// model hub or CDN, and not before it is asked for. The learned arrival-time model: trained on the board, shown
// beside the built-in prediction with its coverage, and offered as a replacement only when change() allows it.
import { test, expect, loadDemo } from './fixtures';
import { ALLOWED_HOSTS } from '../../scripts/bundle-hosts.mjs';

const MODEL_FILES = ['vendor/onnx/ort.wasm.min.js', 'vendor/onnx/ort-wasm-simd-threaded.mjs', 'vendor/onnx/ort-wasm-simd-threaded.wasm', 'vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm', 'vendor/minilm/vocab.txt'];

test('search by meaning finds what keywords miss, with the model from the folder', async ({ app, site }) => {
  test.setTimeout(240_000);
  const { page } = app;
  await loadDemo(app);
  expect(site.requests.some((r) => /vendor\/(onnx|minilm)\//.test(r)), 'nothing of the model loads before it is asked for').toBe(false);

  await page.getByText('Find a shipment, run a command, or ask a question').click();
  const pal = page.getByRole('dialog', { name: 'Command palette' });
  // "harbour" and "crowded" appear in no shipment, exception or case text; shipments waiting at a port do
  await pal.getByLabel('Search').fill('crowded harbour');
  await pal.getByRole('button', { name: /Search by meaning: “crowded harbour”/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Search by meaning' });
  await expect(dlg).toContainText('Nothing found by keywords');
  await expect(dlg).toContainText(/\d+ items searched: shipments, exceptions and closed exceptions/);
  expect(site.requests.some((r) => /vendor\/(onnx|minilm)\//.test(r)), 'opening the search does not load the model').toBe(false);

  await dlg.getByRole('button', { name: /Search by meaning \(loads \d+ MB once\)/ }).click();
  await expect(dlg.getByTestId('model-state')).toContainText('all-MiniLM-L6-v2 (int8), running on this page', { timeout: 180_000 });
  const results = dlg.getByRole('region', { name: 'Results by meaning' });
  await expect(results).toContainText(/\d+ found by meaning/, { timeout: 120_000 });
  await expect(results.locator('li').first()).toContainText('no words in common');
  // and it is relevant: a shipment waiting at a port (or held at the border) comes first
  await expect(results.locator('li').first()).toContainText(/Waiting at the port|customs/i);

  for (const f of MODEL_FILES) expect(site.requests.some((r) => r.endsWith(f)), `${f} served from the folder`).toBe(true);
  const hosts = app.outside.map((u) => new URL(u).hostname);
  expect(hosts.filter((h) => !ALLOWED_HOSTS.includes(h)), 'no outside host besides the allowed ones (no model hub, no CDN)').toEqual([]);
  expect(app.errors).toEqual([]);
});

test('the learned arrival-time model on the prediction quality board, with coverage', async ({ app }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await app.open('data');
  await page.getByRole('group', { name: 'Scale test' }).getByRole('button', { name: '+1,000' }).click();
  await expect(page.getByText(/1,000 simulated shipments added/)).toBeVisible({ timeout: 120_000 });
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'Prediction quality' }).click();
  const sec = main.getByRole('region', { name: 'Learned arrival-time model' });
  await expect(sec).toContainText('Not trained yet. The built-in prediction is in use.');
  await sec.getByRole('button', { name: 'Train and check' }).click();
  const table = sec.getByRole('table', { name: 'Learned model against the built-in prediction' });
  await expect(table).toContainText('Learned, 3 days ahead', { timeout: 120_000 });
  await expect(table).toContainText('Built-in, 1 day ahead');
  await expect(table).toContainText(/\d+ of \d+ \(\d+%\)/); // coverage
  await expect(sec.getByTestId('verdict-72')).toContainText(/real improvement|no clear change|real decline|too few/i);
  await expect(sec).toContainText(/Final set: deliveries .+ looked at once/);
  // replacing the built-in prediction is offered only when the check shows a real improvement
  const verdict = await sec.getByTestId('verdict-72').innerText();
  const offer = sec.getByRole('button', { name: 'Use the learned model for shipments in transit' });
  if (/real improvement/i.test(verdict) && !/real decline/i.test(await sec.getByTestId('verdict-24').innerText())) {
    await offer.click();
    await expect(sec.getByTestId('learned-state')).toContainText('In use for shipments in transit');
    await sec.getByRole('button', { name: 'Go back to the built-in prediction' }).click();
    await expect(sec.getByTestId('learned-state')).not.toContainText('In use');
  } else await expect(offer).toHaveCount(0);
  // the same deliveries cannot be looked at twice
  await sec.getByRole('button', { name: 'Train again and check on newer deliveries' }).click();
  await expect(sec).toContainText('Too few deliveries since the last check');
  expect(app.errors).toEqual([]);
});
