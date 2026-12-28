// What a plan says of a second move on a shipment, and of one that costs more than it avoids (#1592). The plan is the demo's own with
// made-up moves put in, because the demo's figures give neither. The rules are in tests/logic/jointmovestest.ts.
import { test, expect, loadDemo } from './fixtures';

test('a second move says what it adds, and a premium one that loses money says so', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const main = page.locator('main');
  await page.evaluate(() => (location.hash = 'ops'));
  await main.getByRole('button', { name: 'Convene the room' }).first().click();
  await expect(main.locator('section[aria-label="Capacity"]')).toBeVisible({ timeout: 90_000 });
  const edit = () =>
    page.evaluate(() => {
      const key = 'fourpl-os-local-v1';
      const store = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, { event?: Any; events?: Any[] }>;
      type Any = { plan?: { actions?: Any2[]; forecast?: Any2; summary?: string } };
      type Any2 = Record<string, unknown>;
      const plan = Object.values(store).flatMap((d) => (d.event ? [d.event] : (d.events ?? []))).map((e) => e.plan).find((x) => x?.actions?.length && x.forecast);
      if (!plan) return false;
      const a = plan.actions![0];
      const second = { ...a, id: `${String(a.id)}:made-up`, kind: a.kind === 'EXPRESS_ROAD' ? 'PRIORITY_CUSTOMS' : 'EXPRESS_ROAD', costInr: 6500, avoidedInr: 8200, pBase: a.pPlan, pPlan: 0.02, onTop: { after: [a.id], aloneInr: 9900 }, reason: 'Made up for this test' };
      const premium = { ...a, id: `${String(a.id)}:premium`, clientId: 'AUR', costInr: 9000, avoidedInr: 4000, pBase: 0.7, pPlan: 0.3, protects: true, reason: 'Made up for this test' };
      plan.actions = [a, second, premium];
      plan.summary = '3 moves for ₹20,500 bring expected late deliveries from 6.4 to 5.1. It costs ₹5,000 more than it avoids, to protect Aurum Pharma.';
      localStorage.setItem(key, JSON.stringify(store));
      return true;
    });
  await expect.poll(edit, { message: 'the plan is saved' }).toBe(true);
  for (const [width, height] of [[1440, 1000], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await page.reload();
    await main.getByRole('button', { name: /^(Open )?OPS-/ }).first().click();
    const on = main.getByText(/^On top of .+, it adds ₹8,200\. Alone it would avoid ₹9,900: both work on the same delay\.$/);
    await on.scrollIntoViewIfNeeded();
    await expect(on).toBeInViewport({ ratio: 0.9 });
    const loses = main.getByText('It costs more than it avoids. Proposed to protect a premium client, and only a person can order it.');
    await loses.scrollIntoViewIfNeeded();
    await expect(loses).toBeInViewport({ ratio: 0.9 });
    await expect(main.getByText('It costs ₹5,000 more than it avoids, to protect Aurum Pharma.').first()).toBeVisible();
    expect(await main.evaluate((el) => el.scrollWidth - el.clientWidth), `nothing runs off at ${width}`).toBeLessThanOrEqual(1);
  }
  expect(app.errors).toEqual([]);
});
