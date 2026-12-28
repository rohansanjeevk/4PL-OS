// How you decide (#1413): the page's example, then a real habit of accepting one carrier's charge moves that choice first on
// the next invoice, is listed under My work, and stops when switched off. The rules are in tests/logic/habitstest.ts.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

/**
 * Events added by a test wait in the session and join the store before the app's own code runs. Written straight to the
 * store, they were lost now and then: the running app saves its whole copy over them before the page reloads.
 */
async function seedOnReload(page: Page) {
  await page.addInitScript(() => {
    const seed = sessionStorage.getItem('test-seed');
    if (!seed) return;
    sessionStorage.removeItem('test-seed');
    const KEY = 'fourpl-os-local-v1';
    localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), ...JSON.parse(seed) }));
  });
}

test('a habit is offered first, explained, and switched off', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await seedOnReload(page);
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
  // The UI can project invoices before the local store has finished persisting its event batches.
  await expect.poll(() => page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}');
    const all = (Object.values(store) as { event?: any; events?: any[] }[]).flatMap(d => d.event ? [d.event] : (d.events ?? []));
    const seen = new Set<string>();
    return all.filter(e => e.type === 'INVOICE_RECEIVED' && !e.invoice.lines.some((l: any) => l.code === 'OTHER') && !seen.has(e.invoice.lines[0].ref) && !!seen.add(e.invoice.lines[0].ref)).length;
  }), { timeout: 30_000 }).toBeGreaterThanOrEqual(17);
  await page.evaluate(() => {
    const KEY = 'fourpl-os-local-v1';
    const store = JSON.parse(localStorage.getItem(KEY)!);
    const all = (Object.values(store) as { event?: any; events?: any[] }[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
    const seen = new Set<string>();
    const from = all.filter((e) => e.type === 'INVOICE_RECEIVED' && !e.invoice.lines.some((l: any) => l.code === 'OTHER') && !seen.has(e.invoice.lines[0].ref) && !!seen.add(e.invoice.lines[0].ref)).slice(0, 17);
    if (from.length < 17) throw new Error(`only ${from.length} simulated invoices to copy`);
    const seed: Record<string, unknown> = {};
    const put = (e: any) => (seed[`events/${e.id}`] = { kind: 'event', event: e });
    from.forEach((one, i) => {
      const at = i >= 15 ? Date.now() - 6e4 : Date.now() - (50 - i * 3) * 864e5;
      const id = `IHABIT${i}`;
      const amount = i === 16 ? 9000 : 120; // the last is far above any accepted before
      const line = { n: 1, code: 'OTHER', description: 'Handling surcharge', ref: one.invoice.lines[0].ref, amount };
      const base = { aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, actor: one.actor };
      put({ ...one, ...base, id: `evt_habit_r${i}`, invoice: { ...one.invoice, id, number: `HAB-${i}`, lines: [line], total: amount } });
      // and a surcharge this person always approves in full
      const ets = { ...line, code: 'ETS', description: 'EU ETS surcharge', amount: 90 };
      if (i < 16) put({ ...one, ...base, aggregateId: `IPAID${i}`, shipmentId: `IPAID${i}`, id: `evt_paid_r${i}`, invoice: { ...one.invoice, id: `IPAID${i}`, number: `PAID-${i}`, lines: [ets], total: 90 } });
      if (i < 15) put({ ...base, aggregateId: `IPAID${i}`, shipmentId: `IPAID${i}`, id: `evt_paid_a${i}`, source: 'manual', type: 'INVOICE_APPROVED', invoiceId: `IPAID${i}`, amount: 90, occurredAt: at + 6e4, recordedAt: at + 6e4 });
      if (i < 15) put({ ...base, id: `evt_habit_o${i}`, source: 'manual', type: 'INVOICE_LINE_OVERRIDE', invoiceId: id, line: 1, reason: 'agreed', occurredAt: at + 6e4, recordedAt: at + 6e4 });
      if (i === 0) put({ ...one, ...base, id: 'evt_habit_twice', recordedAt: Date.now() - 3e4, invoice: { ...one.invoice, id: 'IHABITX', number: 'HAB-TWICE', lines: [line], total: 120 } });
    });
    sessionStorage.setItem('test-seed', JSON.stringify(seed));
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
  const dispute = page.getByRole('button', { name: /^Dispute \d+ line/ });
  const SOLID = /(^| )bg-ink( |$)/;
  await expect(dispute).toBeVisible(); // nothing is hidden
  await expect(dispute).not.toHaveClass(SOLID);
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('habits-invoice.png') });
  const look = async (name: string) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await line.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath(`${name}-390-light.png`) });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: test.info().outputPath(`${name}-390-dark.png`) });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: test.info().outputPath(`${name}-1440-dark.png`) });
    await page.emulateMedia({ colorScheme: 'light' });
  };
  await look('invoice-accept');
  // more than any accepted before: Accept still moves up, and Dispute stays solid
  await page.locator('main li button').filter({ hasText: 'HAB-16' }).click();
  await expect(line).toContainText('more than any you accepted before');
  await expect(dispute).toHaveClass(SOLID);
  // paying in full is said with its cost, and never put first
  await page.locator('main li button').filter({ hasText: 'PAID-15' }).click();
  await expect(line).toContainText(/you usually approve these in full, \d+ of \d+ times.*That has cost ₹[\d,]+ above the contract/);
  await expect(dispute).toHaveClass(SOLID);
  await expect(page.getByRole('button', { name: 'Accept with a reason' })).toHaveCount(0);
  const inFull = page.getByRole('button', { name: 'Approve in full anyway' });
  await expect(inFull).not.toHaveClass(SOLID);
  expect((await dispute.boundingBox())!.x).toBeLessThan((await inFull.boundingBox())!.x);
  await look('invoice-paid');
  await page.locator('main li button').filter({ hasText: number }).click();

  await line.getByRole('button', { name: 'How you decide' }).click();
  const accepted = mine.getByTestId('habit-pattern').filter({ hasText: 'accepted the line' }).first();
  await accepted.getByRole('button', { name: /^See the \d+ cases/ }).click();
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
  await seedOnReload(page);
  await loadDemo(app);
  await app.open('ops');
  const main = page.locator('main');
  const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
  await expect(convene).toBeVisible({ timeout: 60_000 });
  await convene.click();
  await expect(main).toContainText('Awaiting your decision', { timeout: 90_000 });
  // the plan shows on the page a moment before the app saves it (#879)
  await expect.poll(() => page.evaluate(() => {
    const docs = Object.values(JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}')) as { event?: { type: string }; events?: { type: string }[] }[];
    return docs.some((d) => (d.event ? [d.event] : (d.events ?? [])).some((e) => e.type === 'OPS_PLAN'));
  }), { message: 'the plan is saved', timeout: 30_000 }).toBe(true);
  // five earlier plans, on five days, where this person left out the plan's first move for that client
  const label = await page.evaluate(() => {
    const KEY = 'fourpl-os-local-v1';
    const store = JSON.parse(localStorage.getItem(KEY)!);
    const all = (Object.values(store) as { event?: any; events?: any[] }[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
    const e = all.filter((x) => x.type === 'OPS_PLAN').sort((a, b) => b.recordedAt - a.recordedAt)[0];
    const c = e.plan.actions[0];
    const seed: Record<string, unknown> = {};
    for (let i = 0; i < 5; i++) {
      const at = Date.now() - (20 - i * 3) * 864e5;
      const id = `habitplan${i}`;
      const cand = { ...c, id: `past${i}`, sid: `past${i}`, ref: `PAST-${i}` };
      const base = { aggregateId: id, shipmentId: '_ops', source: 'manual', actor: e.actor };
      seed[`events/evt_hp${i}`] = { kind: 'event', event: { ...base, id: `evt_hp${i}`, type: 'OPS_PLAN', plan: { ...e.plan, id, ref: `OPS-PAST-${i}`, createdAt: at, candidates: [cand], actions: [cand], revises: undefined }, occurredAt: at, recordedAt: at } };
      seed[`events/evt_hd${i}`] = { kind: 'event', event: { ...base, id: `evt_hd${i}`, type: 'OPS_PLAN_DECIDED', planId: id, approved: [], auto: false, occurredAt: at + 6e4, recordedAt: at + 6e4 } };
    }
    sessionStorage.setItem('test-seed', JSON.stringify(seed));
    return c.ref as string;
  });
  await page.reload();
  await main.getByRole('button', { name: /^Open OPS-/ }).first().click({ timeout: 60_000 });
  await expect(main).toContainText('Awaiting your decision', { timeout: 60_000 });
  const line = main.getByTestId('habit-line');
  await expect(line).toHaveAttribute('data-why', 'ask', { timeout: 30_000 });
  await expect(line).toContainText('you left it out the last 5 times');
  await line.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('habits-ask.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await line.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: test.info().outputPath('plan-ask-390-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: test.info().outputPath('plan-ask-390-dark.png') });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await line.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('plan-ask-1440-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  await line.getByRole('button', { name: 'Yes' }).click();
  await expect(line.first()).toContainText('listed last, because you asked for this', { timeout: 30_000 });
  await expect(line).toHaveCount(1); // and nothing is claimed about, or asked for, another client
  const moves = main.getByRole('checkbox', { name: /^Include / });
  const names = await moves.evaluateAll((els) => els.map((x) => x.getAttribute('aria-label')!));
  expect(names[names.length - 1].replace('Include ', '').split(' for ')[0]).toBe((await line.first().textContent())!.split(' for ')[0]);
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
