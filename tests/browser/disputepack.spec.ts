// Freight audit dispute packs (#415): a flagged sample invoice opens a dispute with its evidence, what the OS does not
// hold, a rule-based letter marked as practice data and the export; recording the dispute keeps the letter and what
// was attached on the invoice. Building the pack and the missing list are checked in tests/logic/disputetest.ts.
import { test, expect, loadDemo, sampleRateCards } from './fixtures';

test('a flagged invoice gets a dispute pack, and the letter and attachments are recorded', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await page.getByRole('button', { name: 'To review', exact: true }).click();
  // the sample invoices are seeded by hash: pick one the audit flagged over contract, whatever its number
  const flagged = page.locator('li button').filter({ hasText: 'over contract' }).first();
  await expect(flagged).toBeVisible({ timeout: 30_000 });
  await flagged.click();
  await page.getByRole('button', { name: /^Dispute \d+ lines?/ }).click();
  const dialog = page.getByRole('dialog');
  const pack = dialog.getByTestId('dispute-pack');
  await expect(pack).toBeVisible();
  await expect(pack).toContainText('Practice data');
  await expect(pack.getByTestId('pack-line').first()).toBeVisible();
  // what the OS does not hold is counted (sample rate cards were not read from a contract, so they carry no passage)
  await expect(pack).toContainText(/\d+ items? to attach, \d+ not held/);
  await expect(dialog.getByLabel('Dispute text')).toHaveValue(/practice data/i);
  await expect(dialog.getByLabel('Dispute text')).toHaveValue(/Total in dispute/);
  await expect(dialog.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download the evidence list' })).toBeVisible();
  await expect(dialog.getByText('Nothing is sent from the OS')).toBeVisible();

  // untouched, Escape closes it; with something typed, Escape and a click outside ask first (#1548)
  const open = page.getByRole('button', { name: /^Dispute \d+ lines?/ });
  const ask = page.getByRole('alertdialog', { name: 'Discard what you typed?' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  const letter = dialog.getByLabel('Dispute text');
  const first = await letter.inputValue();
  await letter.fill(`${first} Please answer by Friday.`);
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Keep typing' }).click();
  await expect(letter).toHaveValue(/Please answer by Friday\.$/);
  await expect(letter).toBeFocused();
  await page.mouse.click(5, 300);
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(letter).toHaveValue(first);
  await dialog.getByRole('button', { name: 'Record dispute' }).click();
  await page.getByRole('button', { name: 'Disputed', exact: true }).click();
  const rec = page.getByTestId('dispute-recorded');
  await expect(rec).toBeVisible();
  await expect(rec).toContainText(/Letter drafted by the rules · \d+ items? attached · \d+ not held/);
  expect(app.errors).toEqual([]);
});

test('a letter Claude has rewritten is not lost to Escape or a click outside (#1550)', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  // Claude's stand-in: it returns the rules' letter with one more sentence
  await page.addInitScript(() => {
    const json = async (p: string) => {
      const letter = /<<<BEGIN LETTER>>>\n([\s\S]*)\n<<<END LETTER>>>/.exec(p)?.[1];
      if (!letter) throw new Error('not handled by the stand-in');
      return { subject: 'Disputed charges', body: `${letter}\nThank you for looking into this.` };
    };
    (window as unknown as { claude: unknown }).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return { json, limits: async () => ({}) };
      },
    };
  });
  await loadDemo(app);
  await app.open('audit');
  await page.getByRole('button', { name: /^Rate cards/ }).click();
  await sampleRateCards(page);
  await page.getByRole('button', { name: /^Invoices/ }).click();
  await page.getByRole('button', { name: 'Simulate carrier invoices' }).click();
  await page.getByRole('button', { name: 'To review', exact: true }).click();
  const flagged = page.locator('li button').filter({ hasText: 'over contract' }).first();
  await expect(flagged).toBeVisible({ timeout: 30_000 });
  await flagged.click();
  await page.getByRole('button', { name: /^Dispute \d+ lines?/ }).click();
  const dialog = page.getByRole('dialog');
  const letter = dialog.getByLabel('Dispute text');
  await dialog.getByRole('button', { name: 'Rewrite with Claude' }).click();
  await expect(letter).toHaveValue(/Thank you for looking into this\.$/);
  const ask = page.getByRole('alertdialog', { name: 'Discard what you typed?' });
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Keep typing' }).click();
  await page.mouse.click(5, 300);
  await ask.getByRole('button', { name: 'Keep typing' }).click();
  await expect(letter).toHaveValue(/Thank you for looking into this\.$/);
  // back to the rules' letter there is nothing to lose
  await dialog.getByRole('button', { name: 'Back to the rule-based letter' }).click();
  // that button is gone, and the focus stays in the dialog instead of dropping to the page
  await expect(dialog.getByRole('button', { name: 'Back to the rule-based letter' })).toHaveCount(0);
  await expect(dialog).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
