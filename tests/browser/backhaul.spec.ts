// Return-load suggestions (#2306): an arriving road truck is paired with a waiting order leaving
// the same place, labelled simulated in the sandbox, and nothing is booked or recorded.
import { test, expect } from './fixtures';

const H = 3600_000;
test('an arriving truck is suggested for a waiting return order, and the carrier must confirm', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `bh${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const ms = (code: string, h: number, locationId: string) => ({ code, plannedAt: now + h * H, locationId });
  const events = [
    E(
      {
        type: 'SHIPMENT_CREATED',
        plan: {
          ref: 'BH-TRUCK-1',
          clientId: 'KES',
          origin: 'GGN',
          destination: 'BHW',
          incoterm: 'DAP',
          refs: {},
          weightKg: 8000,
          pieces: 10,
          legs: [
            {
              seq: 1,
              mode: 'road',
              partyId: 'DLV',
              from: 'GGN',
              to: 'BHW',
              details: {},
              milestones: [ms('DEPARTED', -20, 'GGN'), ms('DELIVERED', 10, 'BHW')],
            },
          ],
        },
      },
      'bh-ship-1',
    ),
    E(
      {
        type: 'ORDER_CREATED',
        order: {
          id: 'bh-order-1',
          ref: 'PO-BH-1',
          clientId: 'KES',
          origin: 'BHW',
          destination: 'GGN',
          readyAt: now + 12 * H,
          requiredAt: now + 72 * H,
          incoterm: 'DAP',
          lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: 6000, volumeCbm: 25 }],
          weightKg: 6000,
          volumeCbm: 25,
        },
      },
      'bh-order-1',
    ),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/backhaul': { kind: 'batch', source: 'sim', label: 'Practice backhaul', events } })] as const,
  );

  await app.open('orders');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Return loads for arriving trucks"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('PO-BH-1');
  await expect(panel).toContainText('never a booking or a tender');
  await expect(panel).toContainText('The carrier has to confirm the truck is free after delivery, fits the goods and is willing');
  await expect(panel).toContainText('empty km avoided about');
  await expect(panel).toContainText('(estimate from place distance)');

  // Opening a shipment writes no tender, booking, order or message. (The page does keep its
  // arrival prediction on load, PREDICTIONS_KEPT, and that flush can land during the clicks,
  // so the whole stored length is not the measure.)
  const actedTypes = () =>
    page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { kind?: string; event?: { type?: string }; events?: { type?: string }[] }>;
      return Object.values(docs)
        .flatMap((d) => (d.kind === 'batch' ? (d.events ?? []) : d.event ? [d.event] : []))
        .map((e) => e.type ?? '')
        .filter((t) => /TENDER|BOOKING|ORDER|MESSAGE|OUTREACH|CHASE/.test(t))
        .sort();
    });
  const before = await actedTypes();
  await panel.getByRole('button', { name: 'Open order PO-BH-1' }).click();
  await expect(main.getByLabel('Select PO-BH-1')).toBeChecked();
  await panel.getByRole('button', { name: 'Open shipment BH-TRUCK-1' }).click();
  await expect(page.getByText('BH-TRUCK-1').first()).toBeVisible();
  await page.waitForTimeout(600); // let any debounced storage flush land before comparing
  expect(await actedTypes()).toEqual(before);
  expect(app.errors).toEqual([]);
});
