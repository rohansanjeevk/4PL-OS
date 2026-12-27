// How you decide (#1413): the page's example, then a real habit of accepting one carrier's charge moves that choice first on
// the next invoice, is listed under My work, and stops when switched off. The rules are in tests/logic/habitstest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a habit is offered first, explained, and switched off', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('mywork');
  await page.getByRole('button', { name: 'How you decide' }).click();
  const mine = page.getByTestId('how-i-decide');
  await expect(mine).toContainText('No pattern yet');
  await mine.getByRole('button', { name: 'See an example' }).click();
  await expect(mine).toContainText('A made-up example');
  await expect(mine.getByTestId('habit-pattern').first()).toBeVisible();
  await expect(mine).toContainText('This choice has turned out worse');
  await page.screenshot({ path: test.info().outputPath('habits-1440-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('habits-1440-dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('habits-390-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('habits-390-light.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });

  // fifteen earlier invoices with a surcharge the contract does not name, accepted on fifteen days, and one more to decide;
  // and one billed twice, which keeps its usual order
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await expect(page.locator('main li button').filter({ hasText: 'over contract' }).first()).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const KEY = 'fourpl-os-local-v1';
    const store = JSON.parse(localStorage.getItem(KEY)!);
    const all = (Object.values(store) as { event?: any; events?: any[] }[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
    const seen = new Set<string>();
    const from = all.filter((e) => e.type === 'INVOICE_RECEIVED' && !e.invoice.lines.some((l: any) => l.code === 'OTHER') && !seen.has(e.invoice.lines[0].ref) && !!seen.add(e.invoice.lines[0].ref)).slice(0, 16);
    if (from.length < 16) throw new Error(`only ${from.length} simulated invoices to copy`);
    const put = (e: any) => (store[`events/${e.id}`] = { kind: 'event', event: e });
    from.forEach((one, i) => {
      const at = i === 15 ? Date.now() - 6e4 : Date.now() - (50 - i * 3) * 864e5;
      const id = `IHABIT${i}`;
      const line = { n: 1, code: 'OTHER', description: 'Handling surcharge', ref: one.invoice.lines[0].ref, amount: 120 };
      const base = { aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, actor: one.actor };
      put({ ...one, ...base, id: `evt_habit_r${i}`, invoice: { ...one.invoice, id, number: `HAB-${i}`, lines: [line], total: 120 } });
      if (i < 15) put({ ...base, id: `evt_habit_o${i}`, source: 'manual', type: 'INVOICE_LINE_OVERRIDE', invoiceId: id, line: 1, reason: 'agreed', occurredAt: at + 6e4, recordedAt: at + 6e4 });
      if (i === 0) put({ ...one, ...base, id: 'evt_habit_twice', recordedAt: Date.now() - 3e4, invoice: { ...one.invoice, id: 'IHABITX', number: 'HAB-TWICE', lines: [line], total: 120 } });
    });
    localStorage.setItem(KEY, JSON.stringify(store));
  });
  const number = 'HAB-15';
  await page.reload();
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.locator('main li button').filter({ hasText: 'HAB-TWICE' }).click();
  await expect(page.locator('main')).toContainText('Already billed on invoice HAB-0');
  await expect(page.getByRole('button', { name: /^Dispute 1 line/ })).toBeVisible();
  await page.waitForTimeout(1500); // the line would have loaded by now
  await expect(page.getByRole('button', { name: 'Accept with a reason' })).toHaveCount(0);
  await page.locator('main li button').filter({ hasText: number }).click();
  const line = page.getByTestId('habit-line');
  await expect(line).toContainText(/offered first, because you accepted the line \d+ of \d+ times/, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Accept with a reason' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Dispute \d+ line/ })).toBeVisible(); // nothing is hidden
  await page.screenshot({ path: test.info().outputPath('habits-invoice.png') });

  await line.getByRole('button', { name: 'How you decide' }).click();
  await expect(mine.getByTestId('habit-pattern').first()).toContainText('accepted the line');
  await mine.getByRole('button', { name: /^See the \d+ cases/ }).first().click();
  await expect(mine).toContainText('HAB-');
  while (await mine.getByRole('button', { name: 'Switch off' }).count()) {
    const n = await mine.getByRole('button', { name: 'Switch off' }).count();
    await mine.getByRole('button', { name: 'Switch off' }).first().click();
    await expect(mine.getByRole('button', { name: 'Switch off' })).toHaveCount(n - 1);
  }
  await app.open('audit');
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.locator('main li button').filter({ hasText: number }).click();
  await expect(page.getByRole('button', { name: /^Dispute \d+ line/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Accept with a reason' })).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('after five of the same it asks once, and a yes lists the move last without unticking it', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('ops');
  const main = page.locator('main');
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  await expect(main).toContainText('Awaiting your decision', { timeout: 90_000 });
  // five earlier plans, on five days, where this person left out the plan's first move for that client
  const label = await page.evaluate(() => {
    const KEY = 'fourpl-os-local-v1';
    const store = JSON.parse(localStorage.getItem(KEY)!);
    const all = (Object.values(store) as { event?: any; events?: any[] }[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
    const e = all.filter((x) => x.type === 'OPS_PLAN').sort((a, b) => b.recordedAt - a.recordedAt)[0];
    const put = new Set(e.plan.actions.map((a: any) => a.id));
    // a kind the plan takes in full: one taken in part is not one choice
    const c = e.plan.actions.find((a: any) => e.plan.candidates.every((x: any) => x.kind !== a.kind || x.clientId !== a.clientId || put.has(x.id)));
    if (!c) throw new Error('no move taken in full');
    for (let i = 0; i < 5; i++) {
      const at = Date.now() - (20 - i * 3) * 864e5;
      const id = `habitplan${i}`;
      const cand = { ...c, id: `past${i}`, sid: `past${i}`, ref: `PAST-${i}` };
      const base = { aggregateId: id, shipmentId: '_ops', source: 'manual', actor: e.actor };
      store[`events/evt_hp${i}`] = { kind: 'event', event: { ...base, id: `evt_hp${i}`, type: 'OPS_PLAN', plan: { ...e.plan, id, ref: `OPS-PAST-${i}`, createdAt: at, candidates: [cand], actions: [cand], revises: undefined }, occurredAt: at, recordedAt: at } };
      store[`events/evt_hd${i}`] = { kind: 'event', event: { ...base, id: `evt_hd${i}`, type: 'OPS_PLAN_DECIDED', planId: id, approved: [], auto: false, occurredAt: at + 6e4, recordedAt: at + 6e4 } };
    }
    localStorage.setItem(KEY, JSON.stringify(store));
    return c.ref as string;
  });
  await page.reload();
  await expect(main).toContainText('Awaiting your decision', { timeout: 60_000 });
  const line = main.getByTestId('habit-line');
  await expect(line).toHaveAttribute('data-why', 'ask', { timeout: 30_000 });
  await expect(line).toContainText('you left it out the last 5 times');
  await line.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('habits-ask.png') });
  await line.getByRole('button', { name: 'Yes' }).click();
  await expect(line.first()).toContainText('listed last, because you asked for this', { timeout: 30_000 });
  const moves = main.getByRole('checkbox', { name: /^Include / });
  const names = await moves.evaluateAll((els) => els.map((x) => x.getAttribute('aria-label')!));
  expect(names[names.length - 1].split(' for ')[0]).toBe((await line.first().textContent())!.split(' for ')[0]);
  await expect(moves.last()).toBeChecked();
  expect(names.some((n) => n.endsWith(label))).toBe(true); // still there
  await page.screenshot({ path: test.info().outputPath('habits-asked.png') });
  await line.first().getByRole('button', { name: 'How you decide' }).click();
  const asked = page.getByTestId('habit-asked');
  await expect(asked).toContainText('Not something the app learned');
  await asked.getByRole('button', { name: 'Stop' }).click();
  await expect(asked).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
