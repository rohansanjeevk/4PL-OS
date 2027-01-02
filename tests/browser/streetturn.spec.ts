// Street-turn suggestions (#2314): an arriving import container is paired with a waiting
// export order where the import is unloaded, labelled simulated in the sandbox, and nothing
// is booked or recorded. The shipping line must approve reusing its container.
import { test, expect } from './fixtures';

const H = 3600_000;
test('an arriving import box is suggested for a waiting export, and the line must approve', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `st${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const ms = (code: string, h: number, locationId: string) => ({ code, plannedAt: now + h * H, locationId });
  const events = [
    E(
      {
        type: 'SHIPMENT_CREATED',
        plan: {
          ref: 'ST-BOX-1',
          clientId: 'KES',
          origin: 'CNSHA',
          destination: 'INNSA',
          incoterm: 'CIF',
          refs: {},
          weightKg: 18000,
          pieces: 10,
          legs: [
            {
              seq: 1,
              mode: 'ocean',
              partyId: 'MAEU',
              from: 'CNSHA',
              to: 'INNSA',
              details: { equipment: '40HC' },
              milestones: [ms('DEPARTED', -20 * 24, 'CNSHA'), ms('DISCHARGED', 24, 'INNSA')],
            },
          ],
        },
      },
      'st-ship-1',
    ),
    E(
      {
        type: 'ORDER_CREATED',
        order: {
          id: 'st-order-1',
          ref: 'PO-ST-1',
          clientId: 'KES',
          origin: 'INNSA',
          destination: 'AEJEA',
          readyAt: now + 36 * H,
          requiredAt: now + 10 * 24 * H,
          incoterm: 'FOB',
          lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: 12000, volumeCbm: 40 }],
          weightKg: 12000,
          volumeCbm: 40,
        },
      },
      'st-order-1',
    ),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/streetturn': { kind: 'batch', source: 'sim', label: 'Practice street turn', events } })] as const,
  );

  await app.open('orders');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Street turns for arriving containers"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('PO-ST-1');
  await expect(panel).toContainText('40HC');
  await expect(panel).toContainText('never a booking');
  await expect(panel).toContainText('A real street turn happens where the import is unloaded');
  await expect(panel).toContainText('the shipping line must approve reusing its container');
  await expect(panel).toContainText('2 empty moves avoided');

  // Opening the order and the shipment writes no tender, booking, order or message. (The
  // page does keep its arrival prediction on load, PREDICTIONS_KEPT, and that flush can
  // land during the clicks, so the whole stored length is not the measure.)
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
  await panel.getByRole('button', { name: 'Open order PO-ST-1' }).click();
  await expect(main.getByLabel('Select PO-ST-1')).toBeChecked();
  await panel.getByRole('button', { name: 'Open shipment ST-BOX-1' }).click();
  await expect(page.getByText('ST-BOX-1').first()).toBeVisible();
  await page.waitForTimeout(600); // let any debounced storage flush land before comparing
  expect(await actedTypes()).toEqual(before);
  expect(app.errors).toEqual([]);
});
