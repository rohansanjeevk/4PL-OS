import { test, expect, loadDemo } from './fixtures';

test('a visitor can try feed-health examples without adding a feed', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  await page.getByRole('tab', { name: 'Feed health' }).or(page.getByRole('button', { name: 'Feed health' })).first().click();
  const panel = page.getByTestId('practice-feed-scenarios');
  const result = panel.getByTestId('practice-feed-scenario-result');
  await expect(panel).toContainText('Simulated practice only');
  await expect(panel).toContainText('nothing is recorded');
  await expect(result).toContainText('Arriving as usual · simulated');
  await panel.getByLabel('Example').selectOption('quiet');
  await expect(result).toContainText('Gone quiet · simulated');
  await expect(result).toContainText('Possible next step');
  await panel.getByLabel('Example').selectOption('failing');
  await expect(result).toContainText('Failing · simulated');
  await panel.getByLabel('Example').selectOption('learning');
  await expect(result).toContainText('Too little history · simulated');
  await panel.getByLabel('Example').selectOption('unlogged');
  await expect(result).toContainText('Not known · simulated');
  await expect(page.getByTestId('feed-example-feed')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
