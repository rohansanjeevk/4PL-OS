// Earned autonomy (#247): each kind of move shows whether it has earned the right to be ordered alone, and why.
import { test, expect, loadDemo } from './fixtures';

test('ops room: earned autonomy per kind of move', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('ops');
  const panel = page.getByLabel('Earned autonomy');
  await expect(panel).toContainText('Priority customs clearance');
  await expect(panel).toContainText(/Earned|Not yet|Revoked/);
  await expect(panel).toContainText(/Needs \d+ decisions|under the bar|both clear|Revoked|reviewed outcomes/);
  await panel.getByRole('button', { name: 'Change the bars' }).click();
  await panel.getByLabel('Approval bar').fill('80');
  await panel.getByRole('button', { name: 'Save' }).click();
  await expect(panel).toContainText('bar 80%');
  expect(app.errors).toEqual([]);
});

// #247 terms: the limit for acting alone starts at zero, an admin sets it, and it shows on every screen while on.
test('acting alone: off by default, admin-set limit shown in the header with a banner', async ({ app }) => {
  const { page } = app;
  test.setTimeout(120_000);
  await loadDemo(app);
  await app.open('ops');
  const chip = page.getByRole('button', { name: 'Acting alone' });
  await expect(chip).toContainText('Every move waits for a person');
  const panel = page.getByLabel('Autonomy', { exact: true });
  await expect(panel.getByLabel('Acting alone', { exact: true })).toContainText('Every move waits for a person');
  await panel.getByRole('group', { name: 'Autonomy level' }).getByRole('button', { name: 'Act alone' }).click();
  await panel.getByLabel('Limit for acting alone per move').fill('15000');
  await panel.getByLabel('Limit for acting alone in 24 hours').fill('40000');
  await panel.getByRole('button', { name: 'Save limits' }).click();
  await expect(chip).toContainText('Acting alone up to ₹15,000 a move');
  const banner = page.getByRole('status', { name: 'Limit for acting alone changed' });
  await expect(banner).toContainText('turned on acting alone');
  await app.open('shipments');
  await expect(chip).toContainText('Acting alone up to ₹15,000 a move');
  await chip.click();
  await expect(page.getByLabel('Moves that acted alone')).toBeVisible();
  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
