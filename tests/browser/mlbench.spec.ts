// ML bench (#936): the late-risk journey from question to past check, on practice data.
import { test, expect, loadDemo } from './fixtures';

test('ML bench: a person trains a late-risk prediction and checks it against the past', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('navigation', { name: 'Analytics views' }).getByRole('button', { name: 'ML bench', exact: true }).click();
  const bench = page.getByTestId('ml-bench');
  await expect(bench).toContainText('Practice data');
  await expect(bench.getByRole('button', { name: /5\. Past check/ })).toBeDisabled();
  await bench.getByRole('button', { name: 'Look at the data' }).click();
  await expect(bench).toContainText('Shipments to learn from');
  await bench.getByRole('button', { name: /^Add 400 practice shipments/ }).click();
  await expect(bench.getByRole('status')).toContainText('400 practice shipments added', { timeout: 60_000 });
  await bench.getByRole('button', { name: 'Look at the data again' }).click();
  await expect(bench).toContainText('There is enough to learn from');
  await bench.getByRole('button', { name: 'Use this data' }).click();
  await bench.getByRole('button', { name: 'Train the model' }).click();
  await expect(bench.getByRole('heading', { name: 'What drives it' })).toBeVisible({ timeout: 90_000 });
  await expect(bench.getByRole('list', { name: 'What drives the prediction' }).getByRole('listitem').first()).toContainText(/%/);
  await bench.getByRole('button', { name: 'See the past check' }).click();
  await expect(bench.getByRole('heading', { level: 1 })).toHaveText(/Of the \d+ it ranked riskiest, \d+ were late/);
  await expect(bench.getByTestId('ml-verdict')).toContainText(/ranking (them|shipments) by the delay already showing/);
  await expect(bench.getByRole('table', { name: 'How often each risk level was late' }).getByRole('row')).toHaveCount(4);
  // another question starts again from the data
  await bench.getByRole('button', { name: /1\. Question/ }).click();
  await bench.getByLabel('How far ahead').selectOption('3');
  await expect(bench.getByRole('button', { name: /4\. Result/ })).toBeDisabled();
  expect(app.errors).toEqual([]);
});
