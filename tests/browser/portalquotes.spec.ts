// Self-service quotes (#188), the team's side, which the artifact can run: a request recorded from an email is
// priced from the request, approved for the client, accepted, and becomes an order. The portal half needs Supabase
// (tests/backend/portalquotes.test.ts).
import { test, expect, loadDemo } from './fixtures';

test('a client request is priced, approved, accepted and becomes an order', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('orders');
  await page.getByRole('button', { name: 'Quotes', exact: true }).click();
  const requests = page.getByRole('region', { name: 'Requests from clients' });
  await requests.getByRole('button', { name: 'Record a request' }).click();
  const form = requests.getByRole('form', { name: 'Ask for a quote' });
  await form.getByLabel('What the goods are').fill('Cotton shirts in cartons');
  await form.getByLabel('Pieces').fill('400');
  await form.getByLabel('Weight, kg').fill('9200');
  await form.getByLabel('Volume, cubic metres').fill('48');
  await form.getByLabel('Your order reference (optional)').fill('PO-TEST-188');
  await form.getByRole('button', { name: 'Record the request' }).click();
  const row = requests.getByRole('table', { name: 'Quote requests' }).getByRole('row').filter({ hasText: 'Cotton shirts' });
  await expect(row).toContainText('New');
  await row.getByRole('button', { name: 'Price it' }).click();
  const draft = page.getByRole('region', { name: 'New quote' });
  await expect(draft).toContainText('request: one shipment');
  await draft.getByLabel('Freight cost a shipment').fill('80000');
  await draft.getByRole('button', { name: 'Add lane' }).click();
  await draft.getByRole('button', { name: 'Save the draft' }).click();
  const quote = page.getByRole('region', { name: 'Quote', exact: true });
  await expect(quote.getByLabel('The client’s request')).toContainText('PO-TEST-188');
  await quote.getByRole('button', { name: 'Approve and show the client' }).click();
  await expect(quote).toContainText('Waiting for the client’s answer to version 1');
  await quote.getByRole('button', { name: 'Client accepted' }).click();
  await expect(quote).toContainText('Order PO-TEST-188 created');
  await expect(row).toContainText('Accepted');
  expect(app.errors).toEqual([]);
});
