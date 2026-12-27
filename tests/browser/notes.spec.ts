// Notes with @mentions (#379): a note on an exception, saved and edited with its history kept, and on a shipment.
// The bundle runs as a single local user, so it says mentions are off (the two-person case is in tests/logic/notestest.ts).
import { test, expect } from './fixtures';

test('team notes on an exception and a shipment, internal, with edits kept', async ({ app }) => {
  const { page } = app;
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Guided demo' }).click();
  await page.getByRole('button', { name: 'Load the demo data' }).click();
  await expect
    .poll(async () => {
      const m = /(\d+) shipments tracked, (\d+) delivered/.exec(await page.locator('body').innerText());
      return m ? Number(m[1]) >= 60 && Number(m[2]) >= 20 : false;
    }, { timeout: 90_000, message: 'demo data loaded' })
    .toBe(true);
  await page.getByRole('button', { name: 'Exit the guided demo' }).click();
  await page.evaluate(() => (location.hash = 'exceptions'));

  // the panel beside the list shows notes on whichever exception is selected
  await expect(main.locator('[data-notes^="exception:"]').first()).toContainText('Team notes');

  // the demo keeps running: an exception that clears leaves the list, and the panel moves on to another (#1160). So
  // open its shipment, which keeps every exception it has had, and follow one of them by its reference
  await main.getByRole('button', { name: /^Open shipment/ }).click();
  const target = await page.locator('li[id^="exc-"] [data-notes^="exception:"]').first().getAttribute('data-notes');
  expect(target).toMatch(/^exception:./);
  const notes = page.locator(`[data-notes="${target}"]`);
  await expect(notes).toHaveCount(1);
  await expect(notes).toContainText('Team notes');
  await expect(notes).toContainText('never shown to clients');
  await notes.getByRole('button', { name: 'Add a note' }).click();
  await expect(notes).toContainText('Mentions are off');
  const box = notes.getByRole('textbox', { name: 'Save note' });
  await box.fill('x'.repeat(2001));
  await expect(notes.getByRole('button', { name: 'Save note' })).toBeDisabled();
  await expect(notes).toContainText('2,001 of 2,000 characters');
  await box.fill('Carrier promised a new cut-off by 6 pm.');
  await notes.getByRole('button', { name: 'Save note' }).click();
  await expect(notes).toContainText('Carrier promised a new cut-off by 6 pm.');
  await expect(notes).toContainText('Team notes (1)');

  // an edit is a new version; the earlier text stays in the history
  await notes.getByRole('button', { name: 'Edit' }).click();
  await notes.getByRole('textbox', { name: 'Save edit' }).fill('Carrier promised a new cut-off by 8 pm.');
  await notes.getByRole('button', { name: 'Save edit' }).click();
  await expect(notes).toContainText('8 pm');
  await notes.getByRole('button', { name: /^edited/ }).click();
  await expect(notes).toContainText('6 pm');

  // a shipment has its own notes in its detail panel
  await page.evaluate(() => (location.hash = 'shipments'));
  await main.locator('tbody tr').first().click();
  const shipNotes = page.locator('[data-notes^="shipment:"]');
  await expect(shipNotes).toContainText('Team notes');
  await shipNotes.getByRole('button', { name: 'Add a note' }).click();
  await shipNotes.getByRole('textbox', { name: 'Save note' }).fill('Consignee closed on Saturdays.');
  await shipNotes.getByRole('button', { name: 'Save note' }).click();
  await expect(shipNotes).toContainText('Consignee closed on Saturdays.');
  expect(app.errors).toEqual([]);
});
