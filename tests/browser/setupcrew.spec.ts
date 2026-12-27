// Intake → Client setup (#1384) in a real browser: a practice client's pile becomes one setup, a disagreement is settled
// by a person, the first ten orders and the last 90 days run through it, and one approval writes it. A file that is not made up is not read.
import { test, expect, loadDemo } from './fixtures';

test('a pile of files becomes one setup a person approves', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  const outsideBefore = app.outside.length;
  await page.evaluate(() => (location.hash = 'intake'));
  const m = page.locator('main');
  await m.getByRole('button', { name: 'Client setup', exact: true }).click();
  await expect(m.getByRole('heading', { name: 'Set up a client from their files' })).toBeVisible();
  await expect(m.getByText('Practice files only.', { exact: true })).toBeVisible();

  // a file with nothing that says it is made up is refused
  await m.getByLabel('The client’s files').setInputFiles({ name: 'agreement.txt', mimeType: 'text/plain', buffer: Buffer.from('Service agreement. Payment within 30 days from the invoice date.') });
  await expect(m.getByText(/it does not say it is made up/)).toBeVisible();
  await m.getByRole('button', { name: 'Start again' }).click();

  await m.getByRole('button', { name: 'Try a practice client' }).click();
  await expect(m.getByRole('region', { name: 'The files' }).getByText('Client agreement')).toBeVisible();
  // the value and the words it came from
  await expect(m.getByRole('region', { name: 'Service levels' }).getByText('On-time target: 95%')).toBeVisible();

  // the first ten orders run in practice: billed, or stopped with the line of the file (#1476)
  const first = m.getByRole('region', { name: 'First ten orders' });
  await expect(first.getByText('8 of 10')).toBeVisible();
  await expect(first.getByText(/Tawnyridge Transport, Chakan to Surat/).first()).toBeVisible();
  await first.getByText('Each order, step by step').click();
  await expect(first.getByText('₹49,640').first()).toBeVisible();
  // the question an order waits on stands here, and answering it bills the order
  const moves = first.getByRole('group', { name: /How does Marrowstrait Line move freight/ });
  await moves.getByRole('radio', { name: /sea/i }).check();
  await expect(first.getByText('9 of 10')).toBeVisible();

  // two files disagree: both are shown, and a person picks
  const pay = m.getByRole('group', { name: /Which is right for “payment”\?/ });
  await expect(pay.getByRole('radio')).toHaveCount(2);
  await expect(pay.getByRole('radio', { checked: true })).toHaveCount(0);
  await pay.getByRole('radio', { name: /45 days/ }).check();
  await expect(pay.getByRole('radio', { name: /45 days/ })).toBeChecked();

  // a price table with a column per carrier is read as rates, and names the lane with no quote
  await expect(m.getByRole('region', { name: 'The files' }).getByText(/a column of prices for each of 2 carriers/)).toBeVisible();

  // a line nobody could place is shown, and a person says what it is (#1463)
  const left = m.getByRole('region', { name: 'Seen and not placed' });
  const line = left.getByRole('combobox', { name: /Our own van brings spare parts/ });
  await expect(line).toHaveValue('');
  await line.selectOption({ label: 'It sets nothing up' });
  await expect(left.getByText('Nothing open')).toBeVisible();

  // the last 90 days
  const past = m.getByRole('region', { name: 'Dress rehearsal' });
  await expect(past.getByText('Would have counted as late')).toBeVisible();
  await expect(past.getByText(/billed twice/)).toBeVisible();

  // what is still open is left out and listed; the approval writes the rest
  const approve = m.getByRole('region', { name: 'Approve the setup' });
  await expect(approve.getByText(/left out for now/)).toBeVisible();
  await approve.getByRole('button', { name: 'Approve this setup' }).click();
  await expect(m.getByText(/Kestrelay Home Appliances Private Limited is set up in the sandbox/)).toBeVisible();
  await expect(approve.getByRole('button', { name: 'Approve this setup' })).toBeDisabled();
  expect(app.errors).toEqual([]);
  expect(app.outside.slice(outsideBefore), 'outside requests while the files were read').toEqual([]);
});
