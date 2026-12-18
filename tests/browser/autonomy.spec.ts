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
