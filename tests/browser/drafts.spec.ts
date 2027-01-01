// Text typed about one exception, shipment or claim is never saved on another (#1164): not when the list moves on by
// itself, and not when the person picks another.
import type { Page } from '@playwright/test';
import { test, expect, loadDemo, type App } from './fixtures';

/** The practice network, standing still: nothing arrives while a test is writing. */
async function start(app: App) {
  await app.page.addInitScript(() => localStorage.setItem('fourpl.autoSim', '0'));
  await loadDemo(app);
}
const main = (page: Page) => page.locator('main');
/** The exception the panel beside the list is about. */
const shownExc = async (page: Page) => (await main(page).locator('[data-notes^="exception:"]').getAttribute('data-notes'))!;
const row = (page: Page, i: number) => main(page).getByRole('listbox', { name: 'Exceptions' }).getByRole('option').nth(i).getByRole('button');

test('an exception that leaves the list while a note is being written stays, and gets the note', async ({ app }) => {
  const { page } = app;
  await start(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  await main(page).getByRole('button', { name: /^Not acknowledged/ }).click();
  await row(page, 1).click();
  const first = await shownExc(page);
  await main(page).getByRole('button', { name: 'Add a note' }).click();
  await main(page).getByRole('textbox', { name: 'Save note' }).fill('Half a thought about the first one');
  await main(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await main(page).getByPlaceholder('Add a comment').fill('Half a comment');
  // acknowledging takes it out of this list
  await main(page).getByRole('button', { name: 'Acknowledge', exact: true }).click();
  await page.waitForTimeout(1500); // long enough for the list, and a panel that follows it, to move on
  expect(await shownExc(page)).toBe(first);
  await expect(main(page).getByRole('textbox', { name: 'Save note' })).toHaveValue('Half a thought about the first one');
  await expect(main(page).getByText('no longer in the list shown')).toBeVisible();
  await main(page).getByRole('button', { name: 'Save note' }).click();
  await expect(main(page).locator(`[data-notes="${first}"]`)).toContainText('Team notes (1)');
  await main(page).getByRole('button', { name: 'Post', exact: true }).click();
  await expect(main(page).getByPlaceholder('Add a comment')).toHaveCount(0);
  await expect(main(page).locator(`[data-exception="${first.slice('exception:'.length)}"]`)).toContainText('Half a comment');
  // and the next one has neither
  await row(page, 0).click();
  await expect.poll(() => shownExc(page)).not.toBe(first);
  await expect(main(page).locator('[data-exception]')).not.toContainText('Half a');
  expect(app.errors).toEqual([]);
});

test('picking another exception leaves the text behind, and it is there on coming back', async ({ app }) => {
  const { page } = app;
  await start(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  await main(page).getByRole('button', { name: /^Not acknowledged/ }).click();
  await row(page, 0).click();
  const first = await shownExc(page);
  await main(page).getByRole('button', { name: 'Add a note' }).click();
  await main(page).getByRole('textbox', { name: 'Save note' }).fill('Only for the first');
  await main(page).getByRole('button', { name: 'Comment', exact: true }).click();
  await main(page).getByPlaceholder('Add a comment').fill('Comment for the first');
  await main(page).getByRole('button', { name: 'Resolve…' }).click();
  await main(page).getByLabel('Resolution reason').selectOption('REROUTED');
  await main(page).getByPlaceholder('Note for the audit trail (optional)').fill('Resolution for the first');

  await row(page, 1).click();
  await expect.poll(() => shownExc(page)).not.toBe(first);
  await expect(main(page).getByRole('textbox', { name: 'Save note' })).toHaveCount(0);
  await expect(main(page).getByPlaceholder('Add a comment')).toHaveCount(0);
  await expect(main(page).getByLabel('Resolution reason')).toHaveCount(0);

  // held in memory only: nothing typed reaches browser storage
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/(Only|Comment|Resolution) for the first/);

  await row(page, 0).click();
  await expect.poll(() => shownExc(page)).toBe(first);
  await expect(main(page).getByRole('textbox', { name: 'Save note' })).toHaveValue('Only for the first');
  await expect(main(page).getByPlaceholder('Add a comment')).toHaveValue('Comment for the first');
  await expect(main(page).getByLabel('Resolution reason')).toHaveValue('REROUTED');
  await expect(main(page).getByPlaceholder('Note for the audit trail (optional)')).toHaveValue('Resolution for the first');
  // resolving it with the note still half typed keeps it on screen
  await main(page).getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(main(page).getByText('This exception has been resolved.')).toBeVisible();
  expect(await shownExc(page)).toBe(first);
  await expect(main(page).getByRole('textbox', { name: 'Save note' })).toHaveValue('Only for the first');
  expect(app.errors).toEqual([]);
});

test('the shipment drawer keeps each shipment’s text to itself', async ({ app }) => {
  const { page } = app;
  await start(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  const notes = page.locator('[data-notes^="shipment:"]');
  await main(page).locator('tbody tr').nth(0).click();
  await expect(notes).toBeVisible();
  const first = await notes.getAttribute('data-notes');
  await notes.getByRole('button', { name: 'Add a note' }).click();
  await notes.getByRole('textbox', { name: 'Save note' }).fill('About the first shipment');
  await main(page).locator('tbody tr').nth(1).click();
  await expect(notes).not.toHaveAttribute('data-notes', first!);
  await expect(notes.getByRole('textbox', { name: 'Save note' })).toHaveCount(0);
  await main(page).locator('tbody tr').nth(0).click();
  await expect(notes).toHaveAttribute('data-notes', first!);
  await expect(notes.getByRole('textbox', { name: 'Save note' })).toHaveValue('About the first shipment');
  expect(app.errors).toEqual([]);
});

test('an exception that clears while a comment is being written keeps the comment', async ({ app }) => {
  const { page } = app;
  await start(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  // a truck gone silent: allowing longer silence clears the exception, and nobody has worked on it, so the log no longer shows it
  await main(page).getByLabel('Rule', { exact: true }).selectOption('SILENT_LEG');
  await expect(main(page).locator('h2', { hasText: 'No update from truck' })).toBeVisible();
  const id = (await shownExc(page)).slice('exception:'.length);
  await main(page).getByRole('button', { name: /^Open shipment/ }).click();
  const item = page.locator(`li[id="exc-${id}"]`);
  await item.getByRole('button', { name: 'Comment', exact: true }).click();
  await item.getByPlaceholder('Add a comment').fill('The driver called back');
  await item.getByRole('button', { name: 'Resolve…' }).click();
  await item.getByPlaceholder('Note for the audit trail (optional)').fill('Phone was off');
  const drawer = page.getByRole('complementary', { name: /^Shipment / });
  await page.evaluate(() => (location.hash = 'data'));
  await main(page).getByRole('button', { name: 'Edit thresholds' }).click();
  await main(page).getByLabel('road silenceH').fill('2000');
  await main(page).getByRole('row').filter({ has: page.getByLabel('road silenceH') }).getByRole('button', { name: 'Save' }).click();

  await expect(item).toContainText('This exception has cleared');
  await expect(item.getByPlaceholder('Add a comment')).toHaveValue('The driver called back');
  await expect(item).toContainText('cleared before your resolution was saved');
  await item.getByRole('button', { name: 'Move it to a team note' }).click();
  await expect(item.getByRole('textbox', { name: 'Save note' })).toHaveValue('Phone was off');

  // the panel beside the list shows the same exception and the same text
  await page.evaluate(() => (location.hash = 'exceptions'));
  await drawer.getByRole('button', { name: 'Close (Esc)' }).click();
  const panel = main(page).locator(`[data-exception="${id}"]`);
  await expect(panel).toContainText('This exception has cleared');
  await expect(panel.getByRole('textbox', { name: 'Save note' })).toHaveValue('Phone was off');
  await panel.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(panel).toContainText('The driver called back');
  expect(app.errors).toEqual([]);
});

test('a claim that leaves the list while a note is being written stays, and picking another leaves the text behind', async ({ app }) => {
  const { page } = app;
  await start(app);
  await page.evaluate(() => (location.hash = 'exceptions'));
  // eleven claims, one of them finished below: the shared queue filter only shows on a list of more than
  // ten rows split across queues (#2122), and this test needs its Urgent queue to take the claim out of the list
  for (let i = 0; i < 11; i++) {
    await row(page, i).click();
    await main(page).getByRole('button', { name: 'Open a claim against the carrier' }).click();
    const dlg = page.getByRole('dialog', { name: 'Open a claim' });
    await dlg.getByLabel('Amount claimed').fill(String(1000 * (i + 1)));
    await dlg.getByRole('button', { name: 'Open the claim' }).click();
    await expect(dlg).toHaveCount(0);
  }
  await main(page).getByRole('button', { name: 'Open the claims desk' }).click();
  await main(page).getByRole('button', { name: /^Claims \(11 open\)/ }).click();
  const notes = main(page).locator('[data-notes^="claim:"]');
  const claim = (amount: string) => main(page).locator('li button', { hasText: amount });
  // finish one, so the queues split (10 open, 1 finished) and the filter row shows
  await claim('₹11,000').click();
  await main(page).getByRole('button', { name: 'Withdraw', exact: true }).click();
  await expect(main(page).getByRole('button', { name: 'Queue: urgent claims' })).toBeVisible();
  await claim('₹1,000').click();
  const first = await notes.getAttribute('data-notes');
  await main(page).getByLabel('Settlement note').fill('For the first claim');
  await notes.getByRole('button', { name: 'Add a note' }).click();
  await notes.getByRole('textbox', { name: 'Save note' }).fill('Note on the first claim');
  await claim('₹2,000').click();
  await expect(notes).not.toHaveAttribute('data-notes', first!);
  await expect(main(page).getByLabel('Settlement note')).toHaveValue('');
  await claim('₹1,000').click();
  await expect(main(page).getByLabel('Settlement note')).toHaveValue('For the first claim');
  // it is not urgent, so this list does not hold it
  await main(page).getByRole('button', { name: 'Queue: urgent claims' }).click();
  await expect(notes).toHaveAttribute('data-notes', first!);
  await notes.getByRole('button', { name: 'Save note' }).click();
  await expect(notes).toContainText('Note on the first claim');
  await expect(notes).toHaveAttribute('data-notes', first!);
  expect(app.errors).toEqual([]);
});
