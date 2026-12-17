// The log for an auditor (#150): an admin exports the whole log, the digest is shown to send separately, and
// the downloaded file passes the standalone verifier (tools/verify-log.mjs), which uses none of the app's code.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, loadDemo } from './fixtures';

const verifier = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'verify-log.mjs');

test('the exported log passes the verifier and its digest is shown', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const sec = page.locator('main section[aria-label="History integrity"]');
  await sec.getByRole('button', { name: 'Seal every history' }).click();
  await expect(sec).toContainText(/Sealed \d+ shipment histor/, { timeout: 60_000 });
  const box = sec.getByLabel('Log export for an auditor');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), box.getByRole('button', { name: 'Export the log for an auditor' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^4pl-os log export \d{4}-\d{2}-\d{2} \(practice data\)\.json$/);
  const path = await download.path();
  const shown = (await page.getByTestId('log-digest').innerText()).trim();
  expect(shown).toMatch(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId('log-export')).toContainText('Send this digest separately from the file');
  await expect(page.getByTestId('log-export')).toContainText('node tools/verify-log.mjs');
  await expect(page.getByTestId('log-export')).toContainText('practice data');
  const file = JSON.parse(readFileSync(path, 'utf8'));
  expect(file.digest).toBe(shown);
  expect(file.team).toBe('Sandbox (practice data)');
  const out = execFileSync('node', [verifier, path], { encoding: 'utf8' });
  expect(out).toContain('PASSED: every link and seal matches.');
  expect(out).toContain(`Digest ${shown} (matches the file)`);
  expect(app.errors).toEqual([]);
});
