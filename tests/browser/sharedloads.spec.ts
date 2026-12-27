// Shared loads (#420): open orders of different clients on one route and week are offered as one load, with each
// client's share and saving; what each client sees names only itself; a person approves the pool.
import { test, expect } from './fixtures';

test('different clients\' part-loads are offered as one shared load and approved by a person', async ({ app }) => {
  const { page } = app;
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Generate 12 sample orders' }).click();
  await expect(main.locator('tbody tr').first()).toBeVisible();
  for (let i = 0; i < 8; i++) await main.getByRole('button', { name: '+ 10 sample orders' }).click();
  await main.getByRole('button', { name: 'Shared loads', exact: true }).click();
  const view = main.getByTestId('shared-loads');
  await expect(view).toContainText('Sandbox: these orders are simulated');
  await expect(view).toContainText('never another client’s name, goods or figures');
  const pool = view.getByTestId('shared-pool').first();
  await expect(pool).toBeVisible();
  await expect(pool).toContainText(/saves ₹/);
  const rows = pool.locator('tbody tr');
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  const a = (await rows.nth(0).locator('td').first().innerText()).trim();
  const b = (await rows.nth(1).locator('td').first().innerText()).trim();
  expect(a).not.toBe(b);
  // what each client sees: its own share, no other client and no rupees
  await pool.getByRole('button', { name: 'Show what each client sees' }).click();
  const seen = pool.getByTestId('client-share').locator('li');
  const first = (await seen.nth(0).innerText()).replace(`${a} sees:`, '');
  expect(first).toMatch(/your share \d+% by weight/);
  expect(first).not.toContain(b);
  expect(first).not.toContain('₹');
  await pool.getByRole('button', { name: 'Approve as one load' }).click();
  const approved = view.locator('section[aria-label="Approved shared loads"]');
  await expect(approved).toBeVisible();
  await expect(approved).toContainText(/approved by/);
  // sandbox: offer the one load, record each carrier agreeing, then a person books it (#1469)
  await approved.getByRole('button', { name: 'Offer to carriers' }).first().click();
  await expect(approved.getByRole('button', { name: 'Carrier agreed' }).first()).toBeVisible();
  // the button is redrawn as each carrier agrees, so ask for it again on each try
  await expect(async () => {
    const agreed = approved.getByRole('button', { name: 'Carrier agreed' });
    if ((await agreed.count()) > 0) await agreed.first().click({ timeout: 2_000 });
    await expect(approved.getByRole('button', { name: 'Carrier agreed' })).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await approved.getByRole('button', { name: 'Book shared load' }).first().click();
  await expect(approved.getByTestId('shared-booking').first()).toContainText(/Booked SHL-/);
  await expect(approved.getByTestId('shared-booking').first()).toContainText(/carrier bill ₹/);
  expect(app.errors).toEqual([]);
});
