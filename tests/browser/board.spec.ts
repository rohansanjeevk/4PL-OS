// Personal boards: a chart built from a plain question (no model here), pinned, arranged and shared.
import { test, expect } from './fixtures';

test('a chart from a question, pinned to my board and shared', async ({ app }) => {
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
  await page.evaluate(() => (location.hash = 'analytics'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'My board' }).click();
  await expect(main).toContainText('Nothing pinned yet');
  await main.getByLabel('Ask for a chart').fill('late shipments by carrier');
  await main.getByRole('button', { name: 'Ask Claude to write it' }).click();
  await expect(main).toContainText('No AI in this environment');
  await expect(main.getByLabel('Chart preview')).toContainText('by carrier');
  await main.getByRole('button', { name: 'Pin to my board' }).click();
  await main.getByLabel('Ask for a chart').fill('deliveries by week');
  await main.getByRole('button', { name: 'Build from the question' }).click();
  await main.getByRole('button', { name: 'Pin to my board' }).click();
  const cards = main.locator('[aria-label^="Pinned: "]');
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText('by rule');
  await expect(cards.first().locator('text=Running…')).toHaveCount(0);
  const firstTitle = await cards.first().getAttribute('aria-label');
  await cards.nth(1).getByRole('button', { name: /Move .* up/ }).click();
  await expect.poll(async () => cards.first().getAttribute('aria-label')).not.toBe(firstTitle);
  await main.getByLabel('Share with the team, read-only').click();
  await expect(main.getByLabel('Share with the team, read-only')).toBeChecked();
  expect(app.errors).toEqual([]);
});
