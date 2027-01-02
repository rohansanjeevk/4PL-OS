// Client credit exposure (#2332): owed and draft amounts against a limit an admin set,
// on Client billing, labelled simulated in the sandbox. A client with no limit on record
// is not checked, and nothing is held, blocked, billed or contacted.
import { test, expect } from './fixtures';

const H = 3600_000;
test('a client over the limit on record is flagged; a client with no limit is not checked', async ({ app }) => {
  const { page } = app;
  const now = Date.now();
  let n = 0;
  const E = (x: object, id: string) => ({ id: `ce${++n}`, aggregateId: id, shipmentId: id, occurredAt: now - 72 * H + n, recordedAt: now - 72 * H + n, source: 'sim', actor: 'sim', ...x });
  const invoice = (id: string, number: string, clientId: string, totalInr: number) =>
    E(
      {
        type: 'CLIENT_INVOICE_DRAFTED',
        invoice: { id, number, clientId, from: now - 30 * 24 * H, to: now, lines: [], subtotalInr: totalInr, gstPct: 0, gstInr: 0, totalInr },
      },
      id,
    );
  const events = [
    E({ type: 'CLIENT_CONTRACT_SET', clientId: 'KES', terms: { paymentDays: 45, creditLimitInr: 100_000 } }, 'ce-contract-kes'),
    invoice('ce-inv-1', 'CE-1', 'KES', 80_000),
    E({ type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'ce-inv-1', decision: 'approved' }, 'ce-inv-1'),
    invoice('ce-inv-2', 'CE-2', 'KES', 30_000),
    invoice('ce-inv-3', 'CE-3', 'AUR', 500_000),
  ];
  await page.addInitScript(
    ([key, v]) => {
      localStorage.setItem('fourpl.autoSim', '0');
      if (!localStorage.getItem(key)) localStorage.setItem(key, v);
    },
    ['fourpl-os-local-v1', JSON.stringify({ 'events/creditexposure': { kind: 'batch', source: 'sim', label: 'Practice credit exposure', events } })] as const,
  );

  await app.open('audit');
  const main = page.locator('main');
  await main.getByRole('button', { name: /^Client billing/ }).click();
  const panel = main.locator('section[aria-label="Client credit exposure"]');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('simulated');
  await expect(panel).toContainText('Kestrel Home Appliances');
  await expect(panel).toContainText('Over the limit');
  await expect(panel).toContainText('₹1,10,000');
  await expect(panel).toContainText('Aurum Pharma');
  await expect(panel).toContainText('Not checked');
  await expect(panel).toContainText('none on record');
  await expect(panel).toContainText('never shown to a client');
  await expect(panel).toContainText('nothing is held, blocked, billed or contacted');
  expect(app.errors).toEqual([]);
});
