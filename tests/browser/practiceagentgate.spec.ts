import { test, expect, loadDemo } from './fixtures';

test('a visitor can explore simulated agent controls without changing settings', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /^Everyday work/ }).click();
  const lab = page.getByTestId('practice-agent-gate');
  const result = lab.getByTestId('practice-agent-gate-result');
  await expect(lab).toContainText('Simulated practice only');
  await expect(result).toContainText('No limit for acting alone is set');
  await expect(result).toContainText('not set to act alone');
  await lab.getByLabel('Example mode').selectOption('alone');
  await lab.getByLabel('Example limit').selectOption('set');
  await expect(result).not.toContainText('No limit for acting alone is set');
  await expect(result).toContainText('has not earned it yet');
  await lab.getByLabel('Example action').selectOption('draft');
  await expect(result).toContainText('contacts a client');
  await lab.getByLabel('Example runner').selectOption('worker');
  await expect(result).toContainText('only drafts');
  await expect(page.getByRole('region', { name: 'Changes to the agents' })).toContainText('Every job is in shadow mode');
  expect(app.errors).toEqual([]);
});
