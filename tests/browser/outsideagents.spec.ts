// Outside agents (#1389): in the sandbox, run the fair and forged practice
// deals under Sim & data. Nothing is written or sent.
import { test, expect, loadDemo } from './fixtures';

test('outside agents practice deal closes fair and refuses forged', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'data'));
  const box = page.getByTestId('outside-agents');
  await expect(box).toContainText('Outside agents (simulated)');
  await box.getByRole('button', { name: 'Run the fair agent deal', exact: true }).click();
  await expect(box.getByTestId('outside-agent-fair')).toContainText('waiting for a person');
  await box.getByRole('button', { name: 'Run the forged messages deal', exact: true }).click();
  const forged = box.getByTestId('outside-agent-forged');
  await expect(forged).toContainText('No agreement');
  await expect(forged).toContainText('expired');
  expect(app.errors).toEqual([]);
});
