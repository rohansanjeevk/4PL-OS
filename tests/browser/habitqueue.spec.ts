// Agents' proposals and carriers' prices as habits (#1413, slice 2). Proposals of a kind this person always refuses go last,
// counted, explained and put back with one press, and a late bill of the same kind keeps its place. A bid above the agreed
// rate offers "Ask for a better price" to someone who always asks, and never puts Award first. Rules: habitmoretest.ts.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo, sampleRateCards, type App } from './fixtures';

const KEY = 'fourpl-os-local-v1';
const SOLID = /(^| )bg-ink( |$)/;
/** Added events join the store before the app's own code runs; see habits.spec.ts. The agents' next round is put off. */
async function seedOnReload(page: Page) {
  await page.addInitScript((key) => {
    const seed = sessionStorage.getItem('test-seed');
    if (!seed) return;
    sessionStorage.removeItem('test-seed');
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), ...JSON.parse(seed) }));
    localStorage.setItem('fourpl.agentsRun.sandbox', JSON.stringify({ at: Date.now() }));
  }, KEY);
}
async function shots(page: Page, name: string, at: () => Promise<unknown>) {
  for (const [w, h] of [[1440, 1000], [390, 844]] as const)
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: w, height: h });
      await at();
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
      await page.screenshot({ path: test.info().outputPath(`${name}-${w}-${scheme}.png`) });
    }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 1000 });
}
async function cards(app: App) {
  await app.open('audit');
  await app.page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(app.page);
}

test('proposals this person always refuses go last, and one that is late keeps its place', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await seedOnReload(page);
  await loadDemo(app);
  await cards(app);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  const invoices = () => page.evaluate((key) => (Object.values(JSON.parse(localStorage.getItem(key) ?? '{}')) as any[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? []))).filter((e) => e.type === 'INVOICE_RECEIVED').length, KEY);
  await expect.poll(invoices, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.evaluate((key) => {
    const all = (Object.values(JSON.parse(localStorage.getItem(key)!)) as any[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
    const one = all.find((e) => e.type === 'INVOICE_RECEIVED');
    const party = one.invoice.partyId;
    const other = all.find((e) => e.type === 'INVOICE_RECEIVED' && e.invoice.partyId !== party)?.invoice.partyId ?? 'OTHER';
    const seed: Record<string, unknown> = {};
    const put = (e: any) => (seed[`events/${e.id}`] = { kind: 'event', event: e });
    const DAY = 864e5;
    const add = (id: string, partyId: string, billed: number, at: number, money: number, refused?: boolean) => {
      const line = { n: 1, code: 'OTHER', description: 'Handling', ref: 'NO-REFERENCE', amount: money };
      put({ ...one, id: `evt_q_r${id}`, aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, invoice: { ...one.invoice, id, number: id, partyId, date: billed, ccy: 'INR', lines: [line], total: money } });
      const p = { id: `prop-${id}`, duty: 'finance.audit', action: 'approve', target: { kind: 'invoice', id, ref: id }, key: 'v1', title: `Approve ${id}`, reason: 'It matches the contract.', evidence: [], moneyInr: money, contacts: 'none', simulated: true };
      const base = { aggregateId: p.id, shipmentId: '_agents', source: 'system', duty: p.duty };
      put({ ...base, id: `evt_q_p${id}`, type: 'AGENT_PROPOSED', actor: 'desk:finance.audit', shadow: false, proposals: [p], withdrawn: [], occurredAt: at + 1e3, recordedAt: at + 1e3 });
      if (refused) put({ ...base, id: `evt_q_d${id}`, source: 'manual', type: 'AGENT_DECIDED', actor: one.actor, proposalId: p.id, decision: 'refused', occurredAt: at + 6e4, recordedAt: at + 6e4 });
    };
    const now = Date.now();
    for (let i = 0; i < 16; i++) add(`OLD-${i}`, party, now - (60 - i * 3) * DAY, now - (60 - i * 3) * DAY, 500, true);
    add('LATE-1', party, now - 90 * DAY, now - 9e5, 9000); // most money first: this is the order without habits
    add('CALM-1', party, now, now - 8e5, 8000);
    add('CALM-2', party, now, now - 7e5, 7000);
    add('ELSE-1', other, now, now - 6e5, 6000);
    sessionStorage.setItem('test-seed', JSON.stringify(seed));
  }, KEY);
  // the file that knows the habits comes late: the list shows at once in its usual order, and nothing moves by itself
  let slow = 4000;
  await page.route(/HabitQueue[^/]*\.js/, async (r) => (await new Promise((f) => setTimeout(f, slow)), r.fallback()));
  await page.reload();
  await app.open('ops');
  const everyday = page.getByRole('button', { name: /^Everyday work/ });
  await everyday.click();
  const waits = page.getByRole('region', { name: 'Waiting for a person' });
  const titles = () => waits.getByRole('listitem').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label')).filter((x) => x?.startsWith('Approve')));
  const note = page.getByTestId('proposal-habits');
  const usual = ['Approve LATE-1', 'Approve CALM-1', 'Approve CALM-2', 'Approve ELSE-1'];
  await expect.poll(titles).toEqual(usual);
  await expect(note).toHaveCount(0);
  await expect(note).toContainText('2 of 4 can wait and are of kinds you usually refuse.', { timeout: 30_000 });
  expect(await titles()).toEqual(usual);
  await shots(page, 'proposals-late', () => note.evaluate((e) => e.scrollIntoView({ block: 'center' })));
  await note.getByRole('button', { name: 'List them last' }).click();
  await expect(note).toContainText('2 of 4 moved down the list.');

  // opened again with the file here: every order the list is ever drawn in is the same one
  slow = 0;
  await page.getByRole('button', { name: /^Incidents/ }).click();
  await expect(waits).toHaveCount(0);
  const drawn = await page.evaluate(async () => {
    const seen = new Set<string>();
    [...document.querySelectorAll('button')].find((b) => /^Everyday work/.test(b.textContent!))!.click();
    for (const t = performance.now(); performance.now() - t < 2500; await new Promise((r) => requestAnimationFrame(r))) seen.add([...document.querySelectorAll('li[aria-label^="Approve"]')].map((e) => e.getAttribute('aria-label')).join());
    return [...seen].filter(Boolean);
  });
  expect(drawn).toEqual(['Approve LATE-1,Approve ELSE-1,Approve CALM-1,Approve CALM-2']);
  await expect(note).toContainText('2 of 4 moved down the list.');
  await expect(note).toContainText(/you refused \d+ of \d+ times/);
  await expect(page.getByTestId('proposal-kept')).toContainText('LATE-1, it is past its due date');
  expect(await titles()).toEqual(['Approve LATE-1', 'Approve ELSE-1', 'Approve CALM-1', 'Approve CALM-2']); // none is hidden
  await shots(page, 'proposals', () => note.evaluate((e) => e.scrollIntoView({ block: 'center' })));
  await note.getByRole('button', { name: 'Put them back' }).click();
  await expect.poll(titles).toEqual(['Approve LATE-1', 'Approve CALM-1', 'Approve CALM-2', 'Approve ELSE-1']);
  await expect(note).toContainText('2 of 4 put back');
  await note.getByRole('button', { name: 'List them last again' }).click();
  await expect.poll(titles).toEqual(['Approve LATE-1', 'Approve ELSE-1', 'Approve CALM-1', 'Approve CALM-2']);
  expect(app.errors).toEqual([]);
});

/** The demo has no uncovered leg to offer, so one load is planned, with no carrier asked. */
async function planLoad(page: Page) {
  await page.evaluate(() => (location.hash = 'orders'));
  const main = page.locator('main');
  await main.getByRole('button', { name: 'New order' }).first().click();
  const form = page.getByRole('dialog', { name: 'New order' });
  await form.getByPlaceholder('PO-KES-123456').fill('PO-KES-9001413');
  await form.locator('select').nth(0).selectOption('KES');
  await form.locator('select').nth(1).selectOption('BHW');
  await form.locator('select').nth(2).selectOption('GGN');
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await form.getByLabel('Ready (origin local time)').fill(`${day(7)}T09:00`);
  await form.getByLabel('Required by (date)').fill(day(12));
  await form.getByRole('button', { name: 'Create order' }).click();
  await expect(form).toHaveCount(0, { timeout: 30_000 });
  await main.getByLabel('Select PO-KES-9001413').check();
  await main.getByRole('button', { name: 'Plan load', exact: true }).click();
  const plan = page.getByRole('dialog', { name: /^Plan a load/ });
  await plan.getByLabel(/Autopilot/).uncheck();
  await plan.getByLabel(/Simulated carriers/).uncheck();
  await plan.getByRole('button', { name: 'Plan load', exact: true }).click();
  await expect(plan).toHaveCount(0, { timeout: 30_000 });
}

for (const habit of ['asks', 'awards'] as const)
  test(`a bid above the agreed rate, for someone who always ${habit}`, async ({ app }) => {
    const { page } = app;
    test.setTimeout(240_000);
    await seedOnReload(page);
    await loadDemo(app);
    await cards(app);
    await planLoad(page);
    await app.open('analytics');
    await page.locator('main').getByRole('button', { name: 'Tenders', exact: true }).click();
    const spot = page.locator('main').getByRole('region', { name: 'Spot loads' });
    await spot.getByRole('button', { name: /^Offer to \d+ carriers$/ }).click();
    const card = spot.locator('article').first();
    await card.getByRole('button', { name: 'Add practice bids' }).click();
    await expect(card.getByRole('button', { name: 'Award' }).first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500); // the store saves behind the screen
    // twenty past offers on the same leg, each with this carrier far above its agreed rate, asked or awarded
    await page.evaluate(([key, habit]) => {
      const store = JSON.parse(localStorage.getItem(key)!);
      const DAY = 864e5;
      const seed: Record<string, unknown> = {};
      const all = (Object.values(store) as any[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
      const offered = all.filter((e) => e.type === 'SPOT_OFFERED').pop();
      const bids = all.filter((e) => e.type === 'SPOT_BID' && e.bid.offerId === offered.offer.id);
      const leg = { mode: 'road', from: 'BHW', to: 'GGN' }; // the planned load's only leg
      const card = all.find((e) => e.type === 'RATECARD_PUBLISHED' && e.card.mode === leg.mode);
      const put = (e: any) => (seed[`events/${e.id}`] = { kind: 'event', event: e });
      const now = Date.now();
      const first = bids[0].bid.partyId;
      // the contract with the first carrier for this lane, a year old
      const old = now - 200 * DAY;
      put({ ...card, id: 'evt_card_lane', occurredAt: old, recordedAt: old, actor: offered.actor, source: 'manual', card: { ...card.card, id: `rc:${first}:${leg.from}:${leg.to}`, version: 9, partyId: first, from: leg.from, to: leg.to, ccy: 'INR', basis: 'trip', base: Object.fromEntries(Object.keys(card.card.base).map((size) => [size, bids[0].bid.rateInr])), validFrom: now - 400 * DAY, validTo: now + 400 * DAY, publishedAt: old, publishedBy: offered.actor, source: 'Practice contract' } });
      for (const { bid } of bids.slice(0, 1))
        for (let i = 0; i < 20; i++) {
          const at = now - (70 - i * 3) * DAY;
          const id = `past-${bid.partyId}-${i}`;
          const base = { aggregateId: id, shipmentId: '_spot', source: 'manual', actor: offered.actor };
          const dear = { ...bid, id: `b-${id}`, offerId: id, rate: Math.round(bid.rateInr * 3), ccy: 'INR', rateInr: Math.round(bid.rateInr * 3), via: 'manual' };
          put({ ...base, id: `evt_o_${id}`, type: 'SPOT_OFFERED', offer: { ...offered.offer, id, closesAt: at + DAY }, occurredAt: at, recordedAt: at });
          put({ ...base, id: `evt_b_${id}`, type: 'SPOT_BID', bid: dear, occurredAt: at + 1e3, recordedAt: at + 1e3 });
          if (habit === 'asks') put({ ...base, id: `evt_n_${id}`, type: 'AGENT_NEGOTIATION_OPENED', terms: { id: `n-${id}`, subject: { kind: 'spot', offerId: id, partyId: bid.partyId } }, move: {}, occurredAt: at + 2e3, recordedAt: at + 2e3 });
          put(habit === 'asks' ? { ...base, id: `evt_c_${id}`, type: 'SPOT_CANCELLED', offerId: id, reason: 'No deal', occurredAt: at + 3e3, recordedAt: at + 3e3 } : { ...base, id: `evt_a_${id}`, type: 'SPOT_AWARDED', offerId: id, bidId: dear.id, partyId: bid.partyId, rateInr: dear.rateInr, occurredAt: at + 3e3, recordedAt: at + 3e3 });
        }
      // and the bids to decide now are as dear
      for (const e of bids) put({ ...e, id: `evt_now_${e.bid.partyId}`, bid: { ...e.bid, id: `now-${e.bid.partyId}`, rate: Math.round(e.bid.rateInr * 3), rateInr: Math.round(e.bid.rateInr * 3), ccy: 'INR' }, recordedAt: now, occurredAt: now });
      sessionStorage.setItem('test-seed', JSON.stringify(seed));
    }, [KEY, habit] as const);
    await page.reload();
    await page.locator('main').getByRole('button', { name: 'Tenders', exact: true }).click();
    const open = spot.locator('article').filter({ hasText: 'Bidding closes' }).first();
    const line = open.getByTestId('habit-line').first();
    await expect(line).toBeVisible({ timeout: 30_000 });
    const ask = open.getByRole('button', { name: 'Ask for a better price' });
    const award = open.getByRole('button', { name: 'Award' });
    for (const a of await award.all()) await expect(a).not.toHaveClass(SOLID);
    if (habit === 'asks') {
      await expect(line).toContainText('is offered first');
      const row = open.getByRole('row').filter({ hasText: 'Ask for a better price' }).first();
      const [x, y] = [await row.getByRole('button', { name: 'Ask for a better price' }).boundingBox(), await row.getByRole('button', { name: 'Award' }).boundingBox()];
      expect(x!.y < y!.y || (x!.y === y!.y && x!.x < y!.x)).toBe(true);
    } else {
      await expect(line).toContainText(/That has cost ₹[\d,]+/);
      await expect(ask).toHaveCount(0);
    }
    await shots(page, `price-${habit}`, () => line.evaluate((e) => e.scrollIntoView({ block: 'center' })));
    expect(app.errors).toEqual([]);
  });
