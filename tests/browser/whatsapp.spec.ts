import { test, expect, loadDemo } from './fixtures';

test('practice WhatsApp text goes to the existing inbox with no candidate selected', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await app.open('intake');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Read email', exact: true }).click();
  const practice = main.getByLabel('Practice WhatsApp intake');
  await expect(practice).toContainText('No WhatsApp connection');
  await practice.getByRole('button', { name: 'Stage practice WhatsApp messages' }).click();
  await expect(main.getByRole('heading', { name: /Practice WhatsApp/ })).toBeVisible();
  await expect(main.getByLabel('Include row 1')).not.toBeChecked();
  await expect(main.getByRole('button', { name: 'Post 0 events' })).toBeDisabled();
  expect(app.errors).toEqual([]);
});
