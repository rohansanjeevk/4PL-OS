// Returnable packaging (#2347): the collapsed panel below the Stock by site
// list balances recorded movements by holder, oldest outstanding first, with
// returns beyond what went out counted apart, labelled simulated, and a
// person records a movement there — writing a PACKAGING_MOVED event and
// nothing charged, invoiced or contacted.
import { test, expect } from './fixtures';

const D = 864e5;
test('packaging balances show below the stock list and a return can be recorded', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object) => ({
    id: `pk${++n}`,
    aggregateId: 'packaging',
    occurredAt: now - 90 * D + n,
    recordedAt: now - 90 * D + n,
    source: 'sim',
    actor: 'sim',
    ...x,
  });
  const move = (daysAgo: number, holder: string, kind: string, qty: number, direction: string) => ({
    ...E({ type: 'PACKAGING_MOVED', holder, holderName: holder, kind, qty, direction }),
    occurredAt: now - daysAgo * D,
    recordedAt: now - daysAgo * D,
  });
  const events = [
    // Kestrel: 100 pallets out 90 days ago, 40 back, 50 more out 10 days ago.
    move(90, 'Kestrel Foods', 'pallet', 100, 'out'),
    move(30, 'Kestrel Foods', 'pallet', 40, 'returned'),
    move(10, 'Kestrel Foods', 'pallet', 50, 'out'),
    // Northwind crates: everything came back, and 5 more besides.
    move(60, 'Northwind Traders', 'crate', 20, 'out'),
    move(5, 'Northwind Traders', 'crate', 25, 'returned'),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/packaging': { kind: 'batch', source: 'sim', label: 'Practice packaging', events } })] as const,
  );

  await app.open('orders');
  await page.getByRole('button', { name: 'Stock by site' }).click();
  const view = page.getByLabel('Stock by site');
  const panel = view.locator('section[aria-label="Returnable packaging"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('110 still out with 1 holder');
  await expect(panel).toContainText('simulated');
  // Starts collapsed, rows a list not a table, so the stock tables keep
  // their place and current tests keep their targets.
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).not.toContainText('Kestrel Foods');
  await panel.getByRole('button', { name: 'Show returnable packaging' }).click();
  await expect(panel.locator('table')).toHaveCount(0);
  await expect(panel).toContainText('Kestrel Foods');
  await expect(panel).toContainText('110 still out');
  await expect(panel).toContainText('150 sent out, 40 returned');
  await expect(panel).toContainText('oldest still out 90 days');
  await expect(panel).toContainText('Northwind Traders');
  await expect(panel).toContainText('all returned');
  await expect(panel).toContainText('5 returned beyond what went out, counted apart');
  await expect(panel).toContainText('never inferred from pieces counted');
  await expect(panel).toContainText('not checked, not zero held');
  await expect(panel).toContainText('nothing is charged, invoiced or contacted');

  const actedTypes = () =>
    page.evaluate(() => {
      const docs = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { kind?: string; event?: { type?: string }; events?: { type?: string }[] }>;
      return Object.values(docs)
        .flatMap((d) => (d.kind === 'batch' ? (d.events ?? []) : d.event ? [d.event] : []))
        .map((e) => e.type ?? '');
    });
  const before = await actedTypes();

  // A person records 10 pallets coming back from Kestrel.
  await panel.getByLabel('Packaging direction').selectOption('returned');
  await panel.getByLabel('Packaging quantity').fill('10');
  await panel.getByLabel('Packaging holder').fill('Kestrel Foods');
  await panel.getByRole('button', { name: 'Record packaging movement' }).click();
  await expect(panel).toContainText('Recorded: 10 pallets returned by Kestrel Foods');
  await expect(panel).toContainText('100 still out');
  await expect(panel).toContainText('150 sent out, 50 returned');

  // Recording writes the movement and nothing charged, invoiced or contacted.
  // (Prediction keeping may flush on load, so event types are compared, not
  // stored length.)
  await page.waitForTimeout(600); // let the debounced storage flush land before comparing
  const after = await actedTypes();
  const count = (xs: string[], t: string) => xs.filter((x) => x === t).length;
  const added = [...new Set(after)].filter((t) => count(after, t) > count(before, t));
  expect(count(after, 'PACKAGING_MOVED')).toBe(count(before, 'PACKAGING_MOVED') + 1);
  expect(added.filter((t) => /INVOICE|CHARGE|MESSAGE|CONTACT|TENDER|BOOKING/.test(t))).toEqual([]);
  expect(app.errors).toEqual([]);
});
