// S&OE weekly bridge (#719): the practice week shows plan against actual by client, lane and
// site, gaps past threshold, three actions with owners, and decisions carried into the IBP cycle.
import { test, expect, loadDemo } from './fixtures';

test('S&OE weekly bridge: practice week, gaps, actions and carry into IBP', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'S&OE weekly', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'S&OE weekly bridge' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Add a practice week (sandbox)' }).click();
  await expect(page.getByRole('status')).toContainText('Practice week added in the sandbox', { timeout: 30_000 });
  await expect(page.getByLabel('By client', { exact: true })).toContainText('KES');
  await expect(page.getByLabel('By lane', { exact: true })).toContainText('DEL→BOM');
  await expect(page.getByLabel('By site', { exact: true })).toContainText('HYD');
  await expect(page.getByLabel('Gaps that matter', { exact: true })).toContainText('over plan');
  const actions = page.getByLabel('Short-term actions', { exact: true });
  await expect(actions).toContainText('owner Transport desk');
  await expect(actions).toContainText('owner Control tower');
  await expect(actions).toContainText('owner Planning');
  await expect(page.getByLabel('Decisions log', { exact: true })).toContainText('Review held');
  await expect(page.getByLabel(/Carried into the .* IBP cycle/)).toContainText('Decision (week of');
  expect(app.errors).toEqual([]);
});
