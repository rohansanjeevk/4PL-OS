// One plan (#1386): Orders → One plan chooses loads, routes, carriers and dates for all open orders together and shows
// them beside the step-by-step plan. Nothing is booked until a load is approved; then it is a load and its carriers are asked.
import { test, expect } from './fixtures';

test('practice orders are planned together, compared with step by step, and an approved load asks its carriers', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'One plan', exact: true }).click();
  const view = main.getByTestId('one-plan');
  await expect(view).toContainText('Nothing is booked until you approve a load');
  await expect(view).toContainText('Sandbox: simulated orders and carriers, sample rates');
  await view.getByRole('button', { name: 'Add 30 practice orders' }).first().click();
  const go = view.getByRole('button', { name: 'Work out one plan' });
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await expect(view).toContainText(/3\d open orders to plan together|30 open orders to plan together/);
  await go.click();
  const table = view.getByRole('table', { name: 'One plan against step by step' });
  await expect(table).toBeVisible({ timeout: 90_000 });
  // never worse than the plan it starts from, and it says how good it can prove itself to be
  const total = await table.getByRole('row', { name: /^Total/ }).innerText();
  expect(total).toMatch(/less|same/);
  await expect(view.getByTestId('plan-gap')).toContainText(/Proven the best plan|above the best plan there could be/);
  await expect(view.getByTestId('plan-gap')).toContainText('60 simulated futures');
  const card = view.getByTestId('plan-load').first();
  await card.getByRole('button', { name: 'Approve and ask carriers' }).click();
  const done = card.getByRole('button', { name: /^Approved as LD-/ });
  await expect(done).toBeVisible({ timeout: 30_000 });
  // the approved load's own orders leaving the list do not make the rest of the plan stale
  await expect(view).not.toContainText('Orders have changed');
  await expect(view.getByTestId('plan-load').nth(1).getByRole('button', { name: 'Approve and ask carriers' })).toBeEnabled();
  await done.click();
  await expect(main).toContainText(/Tender|Waiting|sent/i);
  expect(app.errors).toEqual([]);
});
