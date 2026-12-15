// Ask the OS: a question typed in the command bar is answered from the workspace, names the shipments it
// rests on, falls back to search with no model, and opens those shipments as a filter.
import { test, expect } from './fixtures';

test('a question answered from the workspace, citing shipments', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.getByText('Find a shipment, run a command, or ask a question').click();
  await page.getByRole('dialog', { name: 'Command palette' }).getByLabel('Search').fill('which ocean shipments are running late?');
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Ask the OS' });
  await expect(dlg).toContainText('Read as: ocean');
  await expect(dlg.locator('section[aria-label="Answer"]')).toContainText(/shipments match|No shipment/);
  await expect(dlg).toContainText('this is a search');
  const list = dlg.locator('section[aria-label="Shipments cited"] li');
  await expect(list.first()).toContainText(/after plan/);
  await dlg.getByRole('button', { name: 'Open these in Shipments' }).click();
  await expect(page.locator('main')).toContainText('Asked: which ocean shipments are running');
  expect(app.errors).toEqual([]);
});
