// Learning from overrides (#246): a move turned down gets an optional reason, and the room shows what people approve.
import { test, expect, loadDemo } from './fixtures';

test('ops room: a turned-down move, its reason, and what people approve', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('ops');
  await page.getByRole('button', { name: /Convene the room/ }).first().click({ timeout: 20_000 });
  const boxes = page.getByRole('checkbox', { name: /^Include / });
  await expect(boxes.first()).toBeVisible({ timeout: 60_000 });
  if ((await boxes.count()) < 2) test.skip(true, 'the plan has fewer than two moves');
  await boxes.first().uncheck();
  await page.getByRole('button', { name: /^Approve \d+ moves?/ }).click();
  const why = page.getByLabel('Why was this move turned down').first();
  await expect(why).toBeVisible();
  await why.selectOption('Too expensive for what it saves');
  await expect(page.getByText('Turned down: Too expensive for what it saves')).toBeVisible();
  const panel = page.getByLabel('What people approve');
  await expect(panel).toContainText(/\d+ of \d+/);
  await expect(panel).toContainText('Too expensive for what it saves');
  expect(app.errors).toEqual([]);
});
