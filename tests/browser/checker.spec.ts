// The Checker in the control room (#1189): its test on planted faults, and its note beside a proposal that waits for a person.
// What it catches is measured in tests/logic/checkerheldouttest.ts; that nothing gets past it, in checkertest.ts.
import { test, expect, loadDemo } from './fixtures';

test('checker: tested on planted faults, and its note is on each waiting proposal', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  const team = page.getByRole('region', { name: 'The team' });
  const checker = team.getByRole('group', { name: 'Checker', exact: true });
  await expect(checker).toContainText('It can only add a reason to wait');
  await checker.getByRole('button', { name: 'Test it on planted faults' }).click();
  const result = checker.getByRole('region', { name: 'Test of the Checker' });
  await expect(result).toContainText('Simulated', { timeout: 90_000 });
  await expect(result).toContainText('Planted faults caught');
  await result.getByRole('button', { name: /^Show the \d+ kinds/ }).click();
  await expect(result).toContainText('An invoice sent twice');

  await team.getByRole('button', { name: /^Exceptions queue/ }).click();
  await team.getByRole('group', { name: 'Mode of Exceptions queue' }).getByRole('button', { name: 'Proposes' }).click();
  await page.getByRole('button', { name: 'Look now' }).click();
  const waiting = page.getByRole('region', { name: 'Waiting for a person' });
  await expect(waiting.getByTestId('check-note').first()).toContainText(/The Checker/, { timeout: 30_000 });
  expect(app.errors).toEqual([]);
});
