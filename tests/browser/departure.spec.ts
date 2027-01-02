// When to leave (#2310): a waiting order gets estimated departure times on the Orders screen,
// labelled simulated in the sandbox, and nothing is planned, dispatched or recorded.
import { test, expect } from './fixtures';

const H = 3600_000;
test('a waiting order gets when-to-leave advice, and the carrier must confirm a truck', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  const events = [
    {
      id: 'dep1',
      aggregateId: 'dep-order-1',
      shipmentId: 'dep-order-1',
      occurredAt: now - 2 * H,
      recordedAt: now - 2 * H,
      source: 'sim',
      actor: 'sim',
      type: 'ORDER_CREATED',
      order: {
        id: 'dep-order-1',
        ref: 'PO-DEP-1',
        clientId: 'KES',
        origin: 'PNQ',
        destination: 'BOM',
        readyAt: now - H,
        requiredAt: now + 72 * H,
        incoterm: 'DAP',
        lines: [{ sku: 'BOX', description: 'Cartons', qty: 10, weightKg: 5000, volumeCbm: 12 }],
        weightKg: 5000,
        volumeCbm: 12,
      },
    },
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/departure': { kind: 'batch', source: 'sim', label: 'Practice departure', events } })] as const,
  );

  await app.open('orders');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="When to leave"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('PO-DEP-1');
  await expect(panel).toContainText('Leave by');
  await expect(panel).toContainText('in hand (estimate)');
  await expect(panel).toContainText('Every time is an estimate');
  await expect(panel).toContainText('never a plan or a dispatch');
  await expect(panel).toContainText('the carrier has to confirm a truck is free, fits the goods and is willing');

  // Ticking the order from the panel writes no tender, booking, order or message. (The page
  // does keep its arrival prediction on load, PREDICTIONS_KEPT, and that flush can land during
  // the click, so the whole stored length is not the measure.)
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
  await panel.getByRole('button', { name: 'Tick order PO-DEP-1' }).click();
  await expect(main.getByLabel('Select PO-DEP-1')).toBeChecked();
  await page.waitForTimeout(600); // let any debounced storage flush land before comparing
  expect(await actedTypes()).toEqual(before);
  expect(app.errors).toEqual([]);
});
