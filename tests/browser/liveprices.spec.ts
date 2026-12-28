// No made-up price in Live (#1513): a new company takes an order to a dispute letter, on a computer and on a phone, and every
// price a carrier or a letter sees is one a person typed. A load offered before that at a formula price says so.
import { test, expect, type App } from './fixtures';
import type { Page } from '@playwright/test';

const D = 864e5;
const KEY = 'fourpl-os-local-v1';
const TRUCK = '32 ft MXL (15 t)';
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
let n = 0;
const E = (x: object, id = '_new') => ({ id: `lp${++n}`, aggregateId: id, shipmentId: id, occurredAt: Date.now() - 2 * D + n, recordedAt: Date.now() - 2 * D + n, source: 'manual', actor: 'ana', ws: 'live', ...x });
/** What a new company has typed in: a client, one carrier of its own, a lane, an order, and a rate on some other lane. */
const company = () => [
  E({ type: 'REF_CLIENT_SET', client: { id: 'ORION', name: 'Orion Foods', short: 'Orion', sla: 'standard' } }),
  E({ type: 'REF_PARTY_SET', party: { id: 'SAFER', name: 'Safe Roads', kind: 'road', code: 'SAFER', feed: 'Email status' } }),
  E({ type: 'REF_LANE_SET', lane: { id: 'T-BHW-GGN', label: 'Bhiwandi to Gurugram by road', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }], clients: ['ORION'] } }),
  E({ type: 'RATECARD_PUBLISHED', card: { id: 'rc:SAFER:BHW:PNQ', version: 1, partyId: 'SAFER', from: 'BHW', to: 'PNQ', mode: 'road', ccy: 'INR', basis: 'trip', base: { [TRUCK]: 12000 }, charges: [], validFrom: Date.now() - 30 * D, validTo: Date.now() + 300 * D } }),
  E({ type: 'ORDER_CREATED', order: { id: 'OR1', ref: 'PO-OR1', clientId: 'ORION', origin: 'BHW', destination: 'GGN', readyAt: Date.now() + D, requiredAt: Date.now() + 6 * D, incoterm: 'DAP', lines: [{ sku: 'BOX', description: 'Boxes', qty: 10 }], weightKg: 8000, volumeCbm: 30, priority: 'standard' } }),
];
const seed = async (app: App, events: object[]) => {
  await app.page.addInitScript(([key, v]) => {
    localStorage.setItem('fourpl.autoSim', '0');
    localStorage.setItem('fourpl.ws', 'live');
    if (!localStorage.getItem(key)) localStorage.setItem(key, v);
  }, [KEY, JSON.stringify({ 'events/live_new': { kind: 'batch', source: 'manual', label: 'A new company', events } })] as const);
};
const add = (page: Page, event: object) =>
  page.evaluate(([key, e]) => {
    const s = JSON.parse(localStorage.getItem(key as string)!);
    s[`events/live_${(e as { id: string }).id}`] = { kind: 'event', event: e };
    localStorage.setItem(key as string, JSON.stringify(s));
  }, [KEY, event] as const);
/** What the app has saved. It saves 300 ms after the last write (store.ts), after the screen has already changed, so this
 *  waits for the booking itself to be in the saved copy. Only then may a test add to it: a save still to come would undo that. */
const stored = async (page: Page) => {
  type Ev = { type: string; tender?: { rate: number; priced?: string }; plan?: { ref: string }; ws?: string };
  const read = () =>
    page.evaluate((key) => (Object.values(JSON.parse(localStorage.getItem(key)!)) as { event?: Ev; events?: Ev[] }[]).flatMap((d) => (d.event ? [d.event] : (d.events ?? []))), KEY);
  await expect.poll(async () => (await read()).map((e) => e.type), { message: 'the booking is saved' }).toEqual(expect.arrayContaining(['SHIPMENT_CREATED', 'LOAD_BOOKED']));
  const evs = await read();
  return { tenders: evs.filter((e) => e.type === 'TENDER_SENT').map((e) => ({ rate: e.tender!.rate, priced: e.tender!.priced, ws: e.ws })), ref: evs.find((e) => e.type === 'SHIPMENT_CREATED')!.plan!.ref };
};
/** A tab of a grouped app: the list on a computer, the drop-down on a phone. */
const tab = async (page: Page, id: string, name: RegExp) => {
  const main = page.locator('main');
  if ((page.viewportSize()?.width ?? 0) < 768) await main.getByLabel('Tab', { exact: true }).selectOption(id);
  else await main.getByRole('button', { name }).first().click();
};

for (const [size, width, height] of [['1440', 1440, 1000], ['390', 390, 844]] as const)
  test(`a new company in Live, from order to dispute letter, at ${size} px`, async ({ app }) => {
    const { page } = app;
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    await seed(app, company());
    await app.open('orders');
    const main = page.locator('main');
    await expect(main).toContainText('Prices are agreed rates, or ones a person typed');
    await expect(main).not.toContainText('Rates are sample figures');

    // plan the load: no price is shown for a lane nobody has a rate on
    await main.getByLabel('Select PO-OR1').check();
    await main.getByRole('button', { name: /^Plan load/ }).click();
    const plan = page.getByRole('dialog', { name: /^Plan a load/ });
    await expect(plan).toContainText('No carrier has an agreed rate for this load yet');
    await expect(plan).not.toContainText('₹');
    await plan.getByRole('button', { name: 'Plan load', exact: true }).click();

    // the team's own carrier is offered; the ones that come with the app are apart, and nobody has a price
    const leg = main.locator('section').filter({ hasText: 'Leg 1' }).last();
    await expect(leg).toContainText('No carrier has an agreed rate for this leg, so no price is filled in');
    await expect(leg).not.toContainText('₹');
    await expect(main.locator('[id^="carrier-row-"]')).toHaveCount(0);
    const own = leg.getByRole('list', { name: 'No agreed rate for leg 1' });
    await expect(own.getByRole('listitem')).toHaveCount(1);
    await expect(own).toContainText('Safe Roads');
    await expect(leg.getByText('3 well-known carriers your team has not added')).toBeVisible();
    await expect(leg.getByRole('list', { name: /has not added/ })).toBeHidden();
    await leg.scrollIntoViewIfNeeded();
    await shot(page, `offer-${size}`);

    // the typed price keeps its decimals, goes out, and says who typed it
    await own.getByLabel('Rate from Safe Roads').fill('43500.50');
    await own.getByRole('button', { name: 'Send tender' }).click();
    const asked = leg.getByRole('list', { name: 'Asked at another price for leg 1' });
    await expect(asked).toContainText('Price typed by You');
    await asked.getByRole('button', { name: 'Email' }).click();
    const mail = page.getByRole('dialog', { name: /^Tender email/ });
    await expect(mail.getByLabel('Body')).toHaveValue(/Offered rate: ₹43,500\.50 all-in/);
    await shot(page, `email-${size}`);
    await page.keyboard.press('Escape');
    await asked.getByRole('button', { name: 'Accepted' }).click();
    await expect(main).toContainText('Agreed cost');
    await main.getByRole('button', { name: 'Book shipment' }).click();
    await expect(main).toContainText('Booked.');
    await asked.scrollIntoViewIfNeeded();
    await shot(page, `booked-${size}`);

    // the invoice is checked against the typed price, and the letter quotes that and nothing else
    const sent = await stored(page);
    expect(sent.tenders).toEqual([{ rate: 43500.5, priced: 'typed', ws: 'live' }]);
    await add(page, E({ type: 'INVOICE_RECEIVED', invoice: { id: 'INV1', number: 'SR-101', partyId: 'SAFER', date: Date.now(), ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: sent.ref, amount: 52000 }], total: 52000 }, recordedAt: Date.now() }));
    await app.open('audit');
    await page.reload();
    await tab(page, 'invoices', /^Invoices/);
    await main.getByRole('button', { name: /SR-101/ }).first().click();
    await expect(main).toContainText('43,501');
    await main.getByRole('button', { name: /^Dispute 1 line/ }).click();
    const letter = page.getByRole('dialog', { name: /^Dispute SR-101/ });
    await expect(letter.getByLabel('Dispute text')).toHaveValue(/Billed ₹52,000, payable ₹43,500\.50, in dispute ₹8,499\.50\. Accepted tender on LD-.*₹43,500\.50 all-in[^]*Total in dispute: ₹8,499\.50\./);
    await expect(letter.getByTestId('pack-line')).toContainText('Billed ₹52,000 · payable ₹43,500.50 · in dispute ₹8,499.50');
    await letter.getByLabel('Dispute text').scrollIntoViewIfNeeded();
    await shot(page, `letter-${size}`);
    expect(await letter.getByLabel('Dispute text').inputValue()).not.toMatch(/formula|sample/i);
    expect(app.errors).toEqual([]);
  });

test('a load offered before at a formula price says so, and a person replaces it', async ({ app }) => {
  const { page } = app;
  const tender = { id: 'tdr_old', loadId: 'OLD', legSeq: 1, partyId: 'DLV', rank: 1, rate: 48061, ccy: 'INR', rateInr: 48061, expiresAt: Date.now() + D };
  await seed(app, [
    ...company(),
    E({ type: 'LOAD_PLANNED', load: { id: 'OLD', ref: 'LD-OLD', clientId: 'ORION', orderIds: ['OR1'], laneId: 'T-BHW-GGN', equipment: { mode: 'road', type: TRUCK, count: 1, utilVol: 0.5, utilWt: 0.5, label: `1 × ${TRUCK}` }, startAt: Date.now() + D, simulated: false, autopilot: false } }, 'OLD'),
    E({ type: 'TENDER_SENT', tender }, 'OLD'),
    E({ type: 'TENDER_RESPONSE', tenderId: 'tdr_old', loadId: 'OLD', response: 'accepted', via: 'manual' }, 'OLD'),
  ]);
  await app.open('orders');
  const main = page.locator('main');
  await tab(page, 'loads', /^Loads & tenders/);
  await main.getByRole('button', { name: /LD-OLD/ }).click();
  const note = main.getByRole('note', { name: 'Price from a formula' });
  await expect(note).toContainText('₹48,061. That price came from a formula in the app, not from an agreement');
  await expect(main).toContainText('leg 1: a formula price, not agreed');
  await expect(main).not.toContainText('Agreed cost');
  await note.scrollIntoViewIfNeeded();
  for (const [size, width, height] of [['1440', 1440, 1000], ['390', 390, 844]] as const)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme });
      await note.scrollIntoViewIfNeeded();
      await shot(page, `old-${size}-${colorScheme}`);
    }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await note.getByLabel('Price agreed', { exact: true }).fill('47250');
  await note.getByRole('button', { name: 'Use this price' }).click();
  await expect(note).toHaveCount(0);
  await expect(main).toContainText('Agreed cost');
  await expect(main).toContainText('Price replaced (it was ₹48,061, from a formula) by You');
  await shot(page, 'old-replaced-1440');
  expect(app.errors).toEqual([]);
});

test('in the sandbox on a phone, the note about sample rates is in view', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 390, height: 844 });
  await app.open('orders');
  await expect(page.locator('main').getByText(/^Rates are sample figures/).first()).toBeVisible();
  await shot(page, 'sandbox-note-390');
  expect(app.errors).toEqual([]);
});
