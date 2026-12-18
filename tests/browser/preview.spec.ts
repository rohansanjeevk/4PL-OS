// A page marked by scripts/mark-preview.mjs says on every screen that it is a preview; the unmarked
// bundle (the artifact) does not.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, expect, ARTIFACT_DIR, prepare, serve } from './fixtures';

/** A copy of the artifact folder, its index.html marked as a preview, served; closed by the caller. */
async function marked(label: string, commit: string) {
  const dir = join(mkdtempSync(join(tmpdir(), 'preview-')), 'site');
  cpSync(ARTIFACT_DIR, dir, { recursive: true });
  execFileSync(process.execPath, ['scripts/mark-preview.mjs', join(dir, 'index.html'), label, commit]);
  return serve(dir);
}

test('the artifact bundle shows no preview banner', async ({ app }) => {
  await app.open();
  await expect(app.page.getByRole('note', { name: 'Preview deployment' })).toHaveCount(0);
});

test('a marked copy says it is a preview on every screen', async ({ page }) => {
  const site = await marked('pull request #42', '0123456789abcdef');
  const app = await prepare(page, site.url + 'index.html');
  for (const r of ['tower', 'analytics']) {
    await app.open(r);
    const note = page.getByRole('note', { name: 'Preview deployment' });
    await expect(note).toContainText('Preview of pull request #42 at 0123456');
    await expect(note).toContainText('Not the published artifact');
    await expect(note).toContainText('data stays in this browser');
    await expect(note).toContainText('AI features use their rule-based fallbacks');
  }
  expect(app.errors).toEqual([]);
  await site.close();
});

test('a build of main is called a standalone build, not a review preview', async ({ page }) => {
  const site = await marked('main', 'abcdef0123456');
  const app = await prepare(page, site.url + 'index.html');
  await app.open('tower');
  const note = page.getByRole('note', { name: 'Preview deployment' });
  await expect(note).toContainText('Standalone build of main at abcdef0');
  await expect(note).not.toContainText('for review only');
  expect(app.errors).toEqual([]);
  await site.close();
});
