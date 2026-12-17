// What explains a measure (#202): the factors are ranked with a summary written by rules, a factor opens to its
// values, mode is shown as tangled with carrier, and transit time fits too.
import { test, expect, loadDemo } from './fixtures';

test('what explains on time, by factor, holding the others fixed', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('analytics');
  const main = page.locator('main');
  await main.getByRole('button', { name: '90 days' }).click();
  await main.getByRole('button', { name: 'What explains it' }).click();
  await expect(main.getByTestId('factors-summary')).toContainText(/explained most by|No factor stands out/);
  await expect(main.getByTestId('factors-basis')).toContainText(/delivered shipments fitted/);
  await expect(main.getByText('Practice data: shipments here are simulated.')).toBeVisible();
  const table = main.getByRole('table', { name: 'Factors ranked' });
  await expect(table).toContainText('Carrier');
  await expect(table).toContainText('Cannot be told apart from carrier');
  await table.getByRole('button', { name: 'Carrier', exact: true }).click();
  await expect(main.getByRole('table', { name: 'Carrier values' })).toContainText('Most common');
  await main.getByRole('group', { name: 'Outcome' }).getByRole('button', { name: 'Transit time' }).click();
  await expect(main.getByTestId('factors-summary')).toContainText(/transit time|Transit time/);
  expect(app.errors).toEqual([]);
});
