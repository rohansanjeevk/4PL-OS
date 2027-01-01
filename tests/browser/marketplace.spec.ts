// The marketplace (#503), in the sandbox: a practice lane request is checked and posted, two simulated providers
// quote, the quotes are compared side by side with the lowest rate marked, and the request is closed.
import { test, expect } from './fixtures';

test('marketplace: a practice request, quotes compared side by side', async ({ app }) => {
  const { page } = app;
  await app.open('orders');
  const main = page.locator('main');
  await main.getByRole('button', { name: 'Marketplace', exact: true }).click();
  const view = main.getByLabel('Marketplace');
  await expect(view).toContainText('Practice: in the sandbox');
  await expect(view.getByTestId('market-none')).toBeVisible();
  await view.getByRole('button', { name: 'Post a lane request' }).click();
  await view.getByRole('button', { name: 'Post the request' }).click();
  await expect(view.getByRole('status')).toContainText('Give the request a title');
  await view.getByLabel('Request title').fill('North road contract');
  await view.getByLabel('Lane 1 from').fill('Delhi');
  await view.getByLabel('Lane 1 to').fill('Mumbai');
  await view.getByRole('button', { name: 'Add a lane' }).click();
  await view.getByLabel('Lane 2 from').fill('Nhava Sheva');
  await view.getByLabel('Lane 2 to').fill('Rotterdam');
  await view.getByLabel('Lane 2 mode').selectOption('ocean');
  await view.getByRole('button', { name: 'Post the request' }).click();
  await expect(view.getByRole('status')).toContainText('Practice request posted');
  const card = view.getByTestId('market-request');
  await expect(card).toContainText('North road contract');
  await expect(card).toContainText('No quote yet.');
  await card.getByRole('button', { name: 'Add practice quotes' }).click();
  const table = card.getByRole('table', { name: 'Quotes for North road contract' });
  await expect(table).toContainText('Practice Freight Partners (simulated)');
  await expect(table).toContainText('Sample Logistics Co (simulated)');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody span.text-ok').first()).toBeVisible();
  const trust = view.getByLabel('Practice provider trust');
  await expect(trust).toContainText('No current verified practice listings');
  await trust.getByText('Practice verification controls').click();
  await trust.getByRole('button', { name: 'Simulate 30-day check' }).first().click();
  await expect(trust.getByRole('article').first()).toContainText('practice check current (simulated)');
  await expect(trust.getByRole('article').first()).toContainText('No awarded, completed practice shipments to rate');
  await card.getByRole('button', { name: 'Close the request' }).click();
  await expect(card).toContainText('closed');
  expect(app.errors).toEqual([]);
});


test('practice award and referral statement are simulated and approved by a person', async ({ app }) => {
  const { page } = app;
  await app.open('orders');
  await page.locator('main').getByRole('button', { name: 'Marketplace', exact: true }).click();
  const view = page.locator('main').getByLabel('Marketplace');
  await view.getByRole('button', { name: 'Post a lane request' }).click();
  await view.getByLabel('Request title').fill('Practice spot');
  await view.getByLabel('Lane 1 from').fill('Pune');
  await view.getByLabel('Lane 1 to').fill('Mumbai');
  await view.getByLabel('Lane 1 per').selectOption('once');
  await view.getByLabel('Kind').selectOption('spot');
  await view.getByRole('button', { name: 'Post the request' }).click();
  const card = view.getByTestId('market-request').filter({ hasText: 'Practice spot' });
  await card.getByRole('button', { name: 'Add practice quotes' }).click();
  await card.getByLabel('Practice award quote').selectOption({ label: 'Practice Freight Partners (simulated)' });
  await card.getByLabel('Practice fee percent').fill('1');
  await card.getByLabel('Practice GST percent').fill('18');
  await card.getByRole('button', { name: 'Award practice quote' }).click();
  await expect(card).toContainText('Practice award recorded (simulated)');
  const statements = view.getByLabel('Practice referral statements');
  await expect(statements).toContainText('Estimated fee');
  await expect(statements).toContainText('estimated GST');
  await expect(statements).toContainText('Practice award recorded');
  await expect(statements).toContainText('UTC');
  await statements.getByRole('button', { name: 'Approve practice statement' }).click();
  await expect(statements).toContainText('Approved in practice by');
  await expect(statements).toContainText('approval recorded');
  await expect(statements).toContainText('no money is collected or held');
  expect(app.errors).toEqual([]);
});
