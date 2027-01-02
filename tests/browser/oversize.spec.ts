// Oversize readiness (#2321): a waiting order whose planned mode is road and whose largest
// known package will not fit a standard truck is flagged on Orders, labelled simulated in
// the sandbox, and nothing is booked or recorded. A piece that fits turned on the floor is
// not flagged, and an ocean order is not checked against a truck at all.
import { test, expect } from './fixtures';

const H = 3600_000;
test('a road order with a known oversize package is flagged; a turned piece and an ocean order are not', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `ov${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 48 * H + n, recordedAt: now - 48 * H + n, source: 'sim', actor: 'sim', ...x });
  const order = (id: string, ref: string, origin: string, destination: string, sku: string) =>
    E(
      {
        type: 'ORDER_CREATED',
        order: {
          id,
          ref,
          clientId: 'KES',
          origin,
          destination,
          readyAt: now + 24 * H,
          requiredAt: now + 10 * 24 * H,
          incoterm: 'DAP',
          lines: [{ sku, description: 'Press frame', qty: 1, weightKg: 9000, volumeCbm: 30 }],
          weightKg: 9000,
          volumeCbm: 30,
        },
      },
      id,
    );
  const events = [
    E({ type: 'PRODUCT_SET', product: { sku: 'BIG-1', pack: 'crate', l: 10.5, w: 2.2, h: 2.4, grossKg: 9000 } }, 'ov-prod-1'),
    // short and very wide: fits the standard truck turned on the floor, so no flag
    E({ type: 'PRODUCT_SET', product: { sku: 'WIDE-1', pack: 'crate', l: 2.2, w: 9.5, h: 2.4 } }, 'ov-prod-2'),
    order('ov-order-1', 'PO-OV-1', 'BHW', 'GGN', 'BIG-1'),
    order('ov-order-2', 'PO-OV-2', 'BHW', 'GGN', 'WIDE-1'),
    order('ov-order-3', 'PO-OV-3', 'CNSHA', 'BHW', 'BIG-1'),
    // three road orders whose package size is only a guess: most waiting road orders are
    // unchecked, so that list starts collapsed
    order('ov-order-4', 'PO-OV-4', 'BHW', 'GGN', 'GUESS-1'),
    order('ov-order-5', 'PO-OV-5', 'BHW', 'GGN', 'GUESS-2'),
    order('ov-order-6', 'PO-OV-6', 'BHW', 'GGN', 'GUESS-3'),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/oversize': { kind: 'batch', source: 'sim', label: 'Practice oversize', events } })] as const,
  );

  await app.open('orders');
  const main = page.locator('main');
  const panel = main.locator('section[aria-label="Oversize readiness"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('PO-OV-1');
  await expect(panel).toContainText('too length for a 32 ft MXL (15 t)');
  await expect(panel).toContainText('never a booking');
  await expect(panel).toContainText('grants no permit and approves no route');
  await expect(panel).not.toContainText('PO-OV-2');
  await expect(panel).not.toContainText('PO-OV-3');
  const uncheckedToggle = panel.getByRole('button', { name: /Not checked, because a package size is a guess \(3\)/ });
  await expect(uncheckedToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(panel).not.toContainText('PO-OV-4');
  await uncheckedToggle.click();
  await expect(uncheckedToggle).toHaveAttribute('aria-expanded', 'true');
  await expect(panel).toContainText('PO-OV-4 (GUESS-1)');

  // Selecting the order writes no tender, booking, order or message. (The page does keep its
  // arrival prediction on load, PREDICTIONS_KEPT, and that flush can land during the click,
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
  await panel.getByRole('button', { name: 'Select order PO-OV-1' }).click();
  await expect(main.getByLabel('Select PO-OV-1')).toBeChecked();
  await page.waitForTimeout(600); // let any debounced storage flush land before comparing
  expect(await actedTypes()).toEqual(before);
  expect(app.errors).toEqual([]);
});
