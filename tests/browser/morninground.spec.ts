// Morning round (#1470): at 390px the acting controls on Exceptions, My work, Ops, Shipments, the shipment
// drawer (record a delivery with its proof) and Client billing (whether an order has been billed, and what is
// holding it) are at least 44px high, in light and dark, the billing and milestone tables are cards rather
// than a sideways scroll, and the page itself does not scroll sideways. Desk widths are unchanged.
import { test, expect, loadDemo } from './fixtures';

const smallControls = (page: import('@playwright/test').Page, root: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(`${sel} button, ${sel} select, ${sel} input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]):not([type="hidden"])`)]
        .filter((e) => e.offsetParent !== null && e.getBoundingClientRect().height > 0)
        .map((e) => ({ label: e.getAttribute('aria-label') || e.textContent?.trim().slice(0, 40), h: e.getBoundingClientRect().height }))
        .filter((e) => e.h < 43.5),
    root,
  );

test('morning round controls are thumb-sized on a phone', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const route of ['exceptions', 'mywork', 'ops', 'shipments'] as const) {
      await app.open(route);
      expect(await smallControls(page, 'main'), `${scheme} ${route}: controls under 44px`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    }

    // job 4: record a delivery with its proof, in the shipment drawer
    await app.open('shipments');
    await page.locator('main tbody tr').first().click();
    const drawer = page.getByTestId('shipment-drawer');
    await expect(drawer).toBeVisible();
    expect(await smallControls(page, '[data-testid="shipment-drawer"]'), `${scheme} drawer: controls under 44px`).toEqual([]);
    for (const tab of ['Timeline', 'Documents', 'Pieces', /^Event log/] as const) {
      const h = await drawer.getByRole('button', { name: tab }).evaluate((e) => e.getBoundingClientRect().height);
      expect(h, `${scheme} drawer tab ${String(tab)} under 44px`).toBeGreaterThanOrEqual(43.5);
    }
    const milestone = drawer.locator('table.phone-cards tbody tr').first();
    await expect(milestone).toBeVisible();
    expect(await milestone.evaluate((e) => getComputedStyle(e).display)).toBe('block');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
    await expect(drawer).toBeHidden();

    // job 5: whether a client's order has been billed, and what is holding it
    await app.open('audit');
    const main = page.locator('main');
    await main.getByLabel('Tab', { exact: true }).selectOption('billing');
    const queue = main.getByRole('region', { name: 'Delivered, not yet billed' });
    await expect(queue).toBeVisible();
    expect(await smallControls(page, 'main nav[aria-label="Audit views"]'), `${scheme} audit tabs: controls under 44px`).toEqual([]);
    expect(await smallControls(page, '[data-testid="client-billing"]'), `${scheme} client billing: controls under 44px`).toEqual([]);
    const card = queue.locator('table.phone-cards tbody tr').first();
    await expect(card).toBeVisible();
    expect(await card.evaluate((e) => getComputedStyle(e).display)).toBe('block');
    const tabH = await main.getByLabel('Tab', { exact: true }).evaluate((e) => e.getBoundingClientRect().height);
    expect(tabH, `${scheme} audit tab select under 44px`).toBeGreaterThanOrEqual(43.5);
    // figures keep their column name on the card, and an empty figure takes no row
    const amount = card.locator('td[data-label="Amount (INR)"]');
    expect(await amount.evaluate((e) => getComputedStyle(e, '::before').content)).toContain('Amount (INR)');
    expect(await card.evaluate((e) => [...e.querySelectorAll('td:empty')].every((td) => getComputedStyle(td).display === 'none'))).toBe(true);
    expect(await queue.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await app.open('exceptions');
  const desk = await page.locator('main button').first().evaluate((e) => e.getBoundingClientRect().height);
  expect(desk).toBeLessThan(44);
  expect(app.errors).toEqual([]);
});

test('morning round: the five jobs walk at 390px in light and dark', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.setViewportSize({ width: 390, height: 844 });
  const main = page.locator('main');
  const noSideways = async (where: string) =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${where}: sideways scroll`).toBeLessThanOrEqual(390);

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });

    // 1. see what is late and why, and take the worst one
    await app.open('exceptions');
    await main.getByRole('listbox', { name: 'Exceptions' }).getByRole('button').first().click();
    await expect(main.getByRole('button', { name: 'Open shipment ↵' })).toBeVisible();
    await main.getByRole('button', { name: 'Open shipment ↵' }).click();
    const drawer = page.getByTestId('shipment-drawer');
    await expect(drawer).toBeVisible();
    await noSideways(`${scheme} job 1`);
    await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
    await expect(drawer).toBeHidden();

    // 2. approve or refuse a plan, with the cost and what happens if you wait
    await app.open('ops');
    const convene = main.getByRole('button', { name: /Convene the room|Convene again/ }).first();
    const plan = main.getByRole('button').filter({ hasText: 'Awaiting you' }).first();
    await expect(convene.or(plan).first()).toBeVisible({ timeout: 60_000 });
    if (await convene.isVisible()) await convene.click();
    else await plan.click();
    await expect(main).toContainText('Cost of the moves', { timeout: 90_000 });
    await expect(main).toContainText('Exposure');
    const approve = main.getByRole('button', { name: /^Approve/ }).first();
    await approve.scrollIntoViewIfNeeded();
    await expect(approve).toBeVisible();
    await noSideways(`${scheme} job 2`);

    // 3. find a shipment by number and tell someone where it is
    await app.open('shipments');
    const ref = /[A-Z]{2,4}-[0-9A-Z]{4,}/.exec(await main.locator('tbody tr').first().innerText())![0];
    await main.getByLabel('Filter shipments').fill(ref);
    await main.locator('tbody tr').filter({ hasText: ref }).first().click();
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText(ref);
    await expect(drawer).toContainText(/Predicted delivery|Delivered/);
    await noSideways(`${scheme} job 3`);
    await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
    await expect(drawer).toBeHidden();

    // 4. record a delivery with its proof: the form opens, proof can be ticked, nothing is written here
    const undelivered = await page.evaluate(() => {
      type Ev = { type: string; shipmentId: string; classifier?: string; code?: string; plan?: { ref: string; legs: { milestones: { code: string; plannedAt: number }[] }[] } };
      const store = JSON.parse(localStorage.getItem('fourpl-os-local-v1') ?? '{}') as Record<string, { event?: Ev; events?: Ev[] }>;
      const all = Object.values(store).flatMap((d) => (d.event ? [d.event] : (d.events ?? [])));
      const delivered = new Set(all.filter((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.code === 'DELIVERED').map((e) => e.shipmentId));
      // Record is offered once delivery is due within six hours; take the most recently due one not yet recorded
      const due = all
        .filter((e) => e.type === 'SHIPMENT_CREATED' && e.plan && !delivered.has(e.shipmentId))
        .map((e) => ({ ref: e.plan!.ref, at: Math.max(...e.plan!.legs.flatMap((l) => l.milestones.filter((m) => m.code === 'DELIVERED').map((m) => m.plannedAt))) }))
        .filter((x) => x.at < Date.now() + 6 * 3600_000)
        .sort((a, b) => b.at - a.at);
      return due[0]?.ref ?? '';
    });
    expect(undelivered).not.toBe('');
    await main.getByLabel('Filter shipments').fill(undelivered);
    await main.locator('tbody tr').filter({ hasText: undelivered }).first().click();
    await expect(drawer).toBeVisible();
    const deliveredRow = drawer.locator('table.phone-cards tbody tr').filter({ hasText: 'Delivered' }).last();
    await deliveredRow.getByRole('button', { name: 'Record', exact: true }).click();
    await drawer.getByLabel(/POD received/).check();
    await expect(drawer.getByRole('button', { name: 'Record actual' })).toBeVisible();
    await noSideways(`${scheme} job 4`);
    await drawer.getByRole('button', { name: 'Cancel', exact: true }).click();
    await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
    await expect(drawer).toBeHidden();

    // 5. see whether a client's order has been billed, and what is holding it
    await app.open('audit');
    await main.getByLabel('Tab', { exact: true }).selectOption('billing');
    const queue = main.getByRole('region', { name: 'Delivered, not yet billed' });
    const card = queue.locator('table.phone-cards tbody tr').first();
    expect(await card.locator('td[data-label="What needs attention"]').evaluate((e) => getComputedStyle(e, '::before').content)).toContain('What needs attention');
    await expect(card).toContainText(/no complete client price|proof|rate/i);
    await expect(card.getByRole('button')).toBeVisible();
    await noSideways(`${scheme} job 5`);
  }
  expect(app.errors).toEqual([]);
});
