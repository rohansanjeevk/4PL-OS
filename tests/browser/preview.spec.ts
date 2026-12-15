// A page marked by scripts/mark-preview.mjs says on every screen that it is a preview; the unmarked
// bundle (the artifact) does not.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test, expect, BUNDLE_PATH, prepare } from './fixtures';

test('the artifact bundle shows no preview banner', async ({ app }) => {
  await app.open();
  await expect(app.page.getByRole('note', { name: 'Preview deployment' })).toHaveCount(0);
});

test('a marked copy says it is a preview on every screen', async ({ page }) => {
  const copy = join(mkdtempSync(join(tmpdir(), 'preview-')), 'index.html');
  copyFileSync(BUNDLE_PATH, copy);
  execFileSync(process.execPath, ['scripts/mark-preview.mjs', copy, 'pull request #42', '0123456789abcdef']);
  const app = await prepare(page, pathToFileURL(copy).href);
  for (const r of ['tower', 'analytics']) {
    await app.open(r);
    const note = page.getByRole('note', { name: 'Preview deployment' });
    await expect(note).toContainText('Preview of pull request #42 at 0123456');
    await expect(note).toContainText('Not the published artifact');
  }
  expect(app.errors).toEqual([]);
});
