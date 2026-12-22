// A sandbox non-conformance becomes an action and a later, explicitly simulated check (#724).
import { test, expect } from './fixtures';

test('practice quality action and effectiveness check', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await expect(main.getByRole('button', { name: 'Dashboard', exact: true })).toBeVisible();
  const tab = main.getByRole('button', { name: 'Quality improvement', exact: true });
  if (!(await tab.isVisible())) await main.getByRole('button', { name: /^More \(/ }).click();
  await tab.click();
  const panel = main.getByRole('region', { name: 'Quality improvement' });
  await panel.getByRole('button', { name: 'Add practice case' }).click();
  const item = panel.getByRole('article').first();
  await expect(item).toContainText('(simulated)');
  await expect(item).toContainText('Add a handover check');
  await item.getByRole('button', { name: 'Close action' }).click();
  await expect(item).toContainText('closed');
  await item.getByText('Effectiveness check', { exact: true }).click();
  await item.getByLabel('Before total').fill('40');
  await item.getByLabel('Before affected').fill('18');
  await item.getByLabel('After total').fill('40');
  await item.getByLabel('After affected').fill('4');
  await item.getByLabel('Before evidence').fill('Practice before');
  await item.getByLabel('After evidence').fill('Practice after');
  await item.getByRole('button', { name: 'Record check' }).click();
  await expect(item).toContainText('Simulated practice counts.');
  await expect(item).toContainText('18 of 40');
  expect(app.errors).toEqual([]);
});
