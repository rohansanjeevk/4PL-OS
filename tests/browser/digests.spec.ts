// Weekly digests (#211): a digest previews for each role, worded by rules with no AI, and every line opens its screen.
import { test, expect, loadDemo } from './fixtures';

test('digests: each role previews, lines open their screens', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Digests', exact: true }).click();
  const view = page.locator('[aria-label="Digests"].scroll-y');
  await expect(view).toContainText('Practice data');
  for (const role of ['Operations', 'Account managers', 'Leadership']) {
    await view.getByRole('button', { name: role, exact: true }).click();
    const card = page.getByLabel(`Digest for ${role}`);
    for (const s of ['At a glance', 'What changed this week', 'Targets at risk', 'Can the figures be trusted']) await expect(card).toContainText(s);
    await expect(page.getByTestId('digest-text')).toContainText('simulated');
  }
  // A warn line is a red triangle, not a red circle beside green and muted ones (#1556).
  const marks = await page.getByLabel('Digest for Leadership').locator('[data-shape]').evaluateAll((els) => els.map((e) => ({ shape: e.getAttribute('data-shape'), red: e.className.includes('bg-red'), clip: getComputedStyle(e).clipPath })));
  expect(marks.length).toBeGreaterThan(0);
  for (const m of marks) expect(m.shape, JSON.stringify(m)).toBe(m.red ? 'triangle' : 'circle');
  expect(marks.filter((m) => m.red).every((m) => m.clip.includes('polygon'))).toBe(true);
  await view.getByRole('button', { name: 'Account managers', exact: true }).click();
  await expect(page.getByLabel('Digest for Account managers')).not.toContainText(/cost per kg/i);
  await page.getByLabel('Digest for Account managers').getByRole('button', { name: 'open' }).nth(3).click();
  await expect(page.locator('[aria-label="Data quality"].scroll-y').first()).toBeVisible();
  expect(app.errors).toEqual([]);
});
