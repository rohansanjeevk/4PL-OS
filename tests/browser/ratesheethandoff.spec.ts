import { test, expect } from './fixtures';

test('the audit rate-sheet button opens Connect your data on rate cards', async ({ app }) => {
  await app.open('audit');
  await app.page.getByRole('button', { name: 'Live', exact: true }).click();
  await app.page.getByRole('button', { name: /^Rate cards/ }).click();
  await app.page.getByRole('button', { name: 'Bring in a rate sheet' }).click();
  const choices = app.page.getByTestId('connect-data').getByRole('radiogroup', { name: 'What the file holds' });
  await expect(choices.getByRole('radio', { name: 'Rate cards' })).toHaveAttribute('aria-checked', 'true');
  expect(app.errors).toEqual([]);
});
