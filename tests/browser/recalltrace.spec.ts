// Recall trace (#2339): search one recorded SKU and lot under Stock at risk; confirmed
// lines and same-SKU lines with no lot recorded (cannot rule out) show side by side,
// labelled simulated, and searching or exporting writes nothing.
import { test, expect } from './fixtures';

const H = 3600_000;
test('a recorded lot traces confirmed and cannot-rule-out lines', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `rt${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const order = (id: string, ref: string, lotId?: string) =>
    E(
      {
        type: 'ORDER_CREATED',
        order: {
          id,
          ref,
          clientId: 'KES',
          origin: 'BHW',
          destination: 'GGN',
          readyAt: now + 24 * H,
          requiredAt: now + 10 * 24 * H,
          incoterm: 'DAP',
          lines: [{ sku: 'SKU-RT', description: 'Sealed packs', qty: 10, weightKg: 100, volumeCbm: 1, ...(lotId ? { lotId } : {}) }],
          weightKg: 100,
          volumeCbm: 1,
        },
      },
      id,
    );
  const events = [order('rt-order-1', 'PO-RT-1', 'LOT-RT'), order('rt-order-2', 'PO-RT-2'), order('rt-order-3', 'PO-RT-3', 'LOT-OTHER')];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/recalltrace': { kind: 'batch', source: 'sim', label: 'Practice recall trace', events } })] as const,
  );

  await app.open();
  await page.getByRole('button', { name: /Look around/ }).click();
  await page.evaluate(() => (location.hash = 'tower'));
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Recall trace"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('nothing is held, recalled or contacted');
  await panel.getByLabel('Recall SKU').fill('SKU-RT');
  await panel.getByLabel('Recall lot').fill('LOT-RT');
  await panel.getByRole('button', { name: 'Trace this lot' }).click();
  await expect(panel).toContainText('Confirmed (1 line, 10 units)');
  await expect(panel).toContainText('PO-RT-1');
  await expect(panel).toContainText('Cannot rule out (1 line, 10 units)');
  await expect(panel).toContainText('PO-RT-2');
  await expect(panel).toContainText('not recorded');
  await expect(panel).not.toContainText('PO-RT-3');
  await expect(panel).toContainText('different recorded lot');
  await expect(panel).toContainText('export is internal only');

  const downloadPromise = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download internal trace CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('internal-recall-trace');

  // Searching and exporting write no order, booking, tender or message. (Prediction
  // keeping may flush on load, so event types are compared, not stored length.)
  const actedTypes = () =>
    page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { kind?: string; event?: { type?: string }; events?: { type?: string }[] }>;
      return Object.values(docs)
        .flatMap((d) => (d.kind === 'batch' ? (d.events ?? []) : d.event ? [d.event] : []))
        .map((e) => e.type ?? '')
        .filter((t) => /ORDER|BOOK|TENDER|MESSAGE|HOLD|RECALL/.test(t) && t !== 'ORDER_CREATED');
    });
  expect(await actedTypes()).toEqual([]);
  expect(app.errors).toEqual([]);
});
