// The Intake desk (#1184) on practice data: in shadow it shows no answer; once it may propose, a clear message posts, a
// doubtful one asks a person with the words it read, a missing field gets a drafted question, and orders are ignored.
import { test, expect, loadDemo } from './fixtures';

test('the Intake desk judges what waits, and a person decides', async ({ app }, info) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'intake'));
  const main = page.locator('main');
  const desk = main.getByTestId('intake-desk');
  await expect(desk).toContainText('Shadow mode');
  await desk.getByRole('button', { name: 'Add practice messages' }).click();
  await expect(desk).toContainText('4 practice messages added');
  await desk.getByRole('button', { name: 'Check the inbox' }).click();
  await expect(desk).toContainText('keeps its answers until you have decided');
  await expect(main.getByTestId('desk-answer')).toHaveCount(0);

  await desk.getByRole('button', { name: 'Show its answers' }).click();
  await expect(desk).toContainText('Proposes');
  await desk.getByRole('button', { name: 'Check the inbox' }).click();
  const answer = main.getByTestId('desk-answer');
  const open = (name: string) => main.getByRole('listitem').getByRole('button', { name }).click();

  await open('Arrival at another place (practice)');
  await expect(answer).toContainText('Needs a person');
  await expect(answer).toContainText('the place is not where this step is planned');
  await expect(answer).toContainText(/It says .*; on record/);
  await page.screenshot({ path: info.outputPath('desk-doubt.png') });

  await open('Arrival update, please action (practice)');
  await expect(answer).toContainText('Instructions in the text');
  await expect(answer.getByRole('button', { name: 'Post as it says' })).toHaveCount(0);

  await open('Proof of delivery with no date or receiver (practice)');
  await expect(answer).toContainText('the name of the person who received it');
  await page.screenshot({ path: info.outputPath('desk-ask.png') });
  await answer.getByRole('button', { name: 'Put it in Chase carriers' }).click();
  await expect(answer).toHaveCount(0);

  await open('Arrival update (practice)');
  await expect(answer).toContainText('Ready to post');
  await page.screenshot({ path: info.outputPath('desk-post.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath('desk-390.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: info.outputPath('desk-390-dark.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: info.outputPath('desk-dark.png') });
  await answer.getByRole('button', { name: 'Post as it says' }).click();
  await main.getByRole('button', { name: 'Posted & rejected' }).click();
  await open('Arrival update (practice)');
  await expect(main).toContainText('Posted 1 event by');

  await main.getByRole('button', { name: 'Read email' }).click();
  await expect(main.getByTestId('chase').filter({ hasText: 'Missing detail' }).first()).toContainText('Waiting for a person');
  expect(app.errors).toEqual([]);
});
