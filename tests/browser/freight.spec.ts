import { readdirSync } from 'node:fs';
import { test, expect, loadDemo, ARTIFACT_DIR, WITH_3D } from './fixtures';

test.use(WITH_3D);

// Only the two Draco files the trimmed loader names are in the folder (#339): three's WebAssembly decoder and its
// wrapper, decoder.txt. Not the decoder for browsers without WebAssembly, the glTF variant or a rewritten wrapper.
test('the folder carries only the Draco decoder files in use', () => {
  const files = readdirSync(ARTIFACT_DIR);
  expect(files.filter(f => /^draco_decoder\..*\.wasm$/.test(f))).toHaveLength(1);
  expect(files.filter(f => /^decoder\..*\.txt$/.test(f))).toHaveLength(1);
  expect(files.filter(f => /^draco_decoder\..*\.js$|^draco_wasm_wrapper/.test(f))).toEqual([]);
});

test('dock and yard models load on demand and close cleanly', async ({ app }) => {
  const { page } = app;
  test.skip(!(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))), 'WebGL2 unavailable');
  const files: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (/\.(drc|ktx2)\b|draco|decoder/.test(path)) files.push(path);
  });
  await loadDemo(app);
  await app.open('network');
  await page.getByRole('button', { name: 'Docks', exact: true }).click();
  const docks = page.getByLabel('Dock appointments');
  await docks.getByRole('button', { name: 'Use sample dock records' }).click();
  const open = docks.getByRole('button', { name: 'Show simulated 3D dock' });
  await expect(open).toBeVisible({ timeout: 30_000 });
  expect(files).toHaveLength(0);
  await open.click();
  await expect(docks.getByText('Dock model ready.')).toBeVisible();
  expect(files.some(path => /\.ktx2\b/.test(path))).toBe(true);
  expect(files.filter(path => /\.drc\b/.test(path))).toHaveLength(3);
  // decoded through the trimmed loader: its WebAssembly decoder and wrapper, nothing else (#339)
  expect(files.filter(path => /\/draco_decoder\.[^/]*\.wasm$/.test(path))).toHaveLength(1);
  expect(files.filter(path => /\/decoder\.[^/]*\.txt$/.test(path))).toHaveLength(1);
  expect(files.filter(path => /draco_decoder\.[^/]*\.js$|draco_wasm_wrapper/.test(path))).toEqual([]);
  await page.getByRole('tab', { name: 'Yard twin' }).click();
  await expect(docks.getByText('Yard model ready.')).toBeVisible();
  const canvas = docks.getByRole('img', { name: 'Simulated yard' }).locator('canvas');
  await expect(canvas).toBeVisible();
  await docks.getByRole('button', { name: 'Close simulated 3D yard' }).click();
  await expect(canvas).toHaveCount(0);
});
