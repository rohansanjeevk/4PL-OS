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
  await expect(view).toContainText('Sandbox: simulated orders and carriers. Sample rates, except where your team has agreed one');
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
  // new orders arrive: only what they touch is planned again, and the approved load is left alone (#1475)
  await view.getByRole('button', { name: 'Add 30 practice orders' }).first().click();
  const since = view.getByTestId('plan-changed');
  await expect(since).toContainText(/\d+ to add/, { timeout: 30_000 });
  await expect(view.getByTestId('plan-load').nth(1).getByRole('button', { name: 'Approve and ask carriers' })).toBeDisabled();
  await since.getByRole('button', { name: 'Plan the change' }).click();
  await expect(view.getByTestId('plan-moves')).toContainText(/Planned around the change, with \d+ orders added/, { timeout: 30_000 });
  await expect(view.getByTestId('plan-moves')).toContainText('only where that saves at least ₹3,000, an assumption');
  await expect(view.getByTestId('plan-changed')).toHaveCount(0);
  await expect(view).not.toContainText('No load found for');
  // from nothing again: the best plan so far is on the screen while the solver looks on, and can be taken
  // (with more orders again, so that the solver is still at it when the plan is taken)
  await view.getByRole('button', { name: 'Add 30 practice orders' }).first().click();
  await expect(view.getByTestId('plan-changed')).toBeVisible({ timeout: 30_000 });
  // The solver can finish a moment after its first better plan, which leaves no time to look and then click from out here
  // (it made this test fail on main). So the page itself notes what it showed and takes the plan the moment it is there.
  await page.evaluate(() => {
    const w = window as unknown as { livePlan?: { text: string; approve: boolean } };
    const see = new MutationObserver(() => {
      const live = document.querySelector('[data-testid="plan-live"]');
      if (!live) return;
      see.disconnect();
      const button = (from: ParentNode | null, name: string) => [...(from?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === name);
      w.livePlan = { text: live.textContent ?? '', approve: !button(document.querySelector('[data-testid="plan-load"]'), 'Approve and ask carriers')!.disabled };
      button(live, 'Use this plan')!.click();
    });
    see.observe(document.body, { childList: true, subtree: true });
  });
  await view.getByRole('button', { name: 'Plan again', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { livePlan?: { text: string; approve: boolean } }).livePlan), { timeout: 60_000 }).toEqual({ text: expect.stringContaining('best plan so far'), approve: false });
  await expect(view.getByTestId('plan-live')).toHaveCount(0);
  await expect(view.getByTestId('plan-load').nth(1).getByRole('button', { name: 'Approve and ask carriers' })).toBeEnabled();
  await main.getByRole('button', { name: /^Loads & tenders/ }).first().click();
  await expect(main).toContainText(/Tender|Waiting|sent/i);
  expect(app.errors).toEqual([]);
});

test('“Why not?” is answered with a price, an impossible change says what clashes, and a wish kept stays with its reason (#1387)', async ({ app }) => {
  const { page } = app;
  test.setTimeout(150_000);
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'One plan', exact: true }).click();
  const view = main.getByTestId('one-plan');
  await view.getByRole('button', { name: 'Add 30 practice orders' }).first().click();
  const go = view.getByRole('button', { name: 'Work out one plan' });
  await expect(go).toBeEnabled({ timeout: 30_000 });
  await go.click();
  await expect(view.getByTestId('plan-gap')).toBeVisible({ timeout: 90_000 });
  // a question that is none of the four changes is refused in words
  const all = view.getByLabel('Ask about the plan');
  await all.fill('make everything cheaper');
  await all.press('Enter');
  await expect(view.getByTestId('plan-why').first()).toContainText(/Which order|can’t match/);
  // the last load has orders ready days from now: today is impossible, and the clash names the ready date
  const card = view.getByTestId('plan-load').last();
  await card.getByRole('button', { name: /^Why, or what if/ }).first().click();
  const why = card.getByTestId('plan-why');
  await why.getByLabel('Kind of change').selectOption({ label: 'left on' });
  await why.getByLabel('Changed to').selectOption({ index: 1 });
  await why.getByRole('button', { name: 'Price it' }).click();
  await expect(why.getByTestId('plan-clash')).toContainText('is not ready until', { timeout: 60_000 });
  // why this: the other ways, each with a price or a reason
  await why.getByRole('button', { name: 'Why this?' }).click();
  await expect(why.getByTestId('plan-answer').nth(1)).toBeVisible({ timeout: 60_000 });
  const priced = why.getByTestId('plan-answer').filter({ has: page.getByLabel('Why you want this') }).first();
  await expect(priced).toContainText(/₹[\d,]+ (more|less)|costs the same/);
  await priced.getByLabel('Why you want this').fill('The site asked for it');
  await priced.getByRole('button', { name: 'Change the plan' }).click();
  await expect(view.getByTestId('plan-wishes')).toContainText('The site asked for it', { timeout: 30_000 });
  await expect(view.getByTestId('plan-gap')).toContainText('Changed as asked');
  // taking it back says the plan no longer fits
  await view.getByTestId('plan-wishes').getByRole('button', { name: 'Take back' }).click();
  await expect(view).toContainText('Plan again to use them');
  expect(app.errors).toEqual([]);
});
