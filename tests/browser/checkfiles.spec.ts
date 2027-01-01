// Freight files as companies keep them (#1628), through the public page itself (#1621): what a visitor is shown is the answer worked
// out by hand for each file, in words that ask and do not accuse. Correct bills with two GST rates are among them.
import { test, expect } from '@playwright/test';
import { checkSite, csvRows } from './_checksite';
import { ORDINARY, type Ordinary } from '../logic/_ordinaryfiles';

let url = '';
let stop = () => {};
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  test.setTimeout(180_000);
  ({ url, stop } = await checkSite());
});
test.afterAll(() => stop());

const sea: [string, number][] = [['Ocean freight', 100000], ['Terminal handling', 15000], ['Documentation fee', 5000]];
const gst = (name: string, lines: [string, number][], found: Ordinary['answer']['found'] = [], asked: [string, number][] = []): Ordinary => ({
  name: `GST: ${name}`, layout: '',
  invoices: [['Invoice No', 'Carrier', 'Invoice Date', 'Reference', 'From', 'To', 'Particulars', 'Amount'], ...lines.map(([c, a]) => ['G-1', 'Marrowby Line', '05-Nov-2026', 'MRBU4403861', 'Nhava Sheva', 'Rotterdam', c, String(a)])],
  rates: [['Carrier', 'From', 'To', 'Charge', 'Rate'], ...lines.filter(([c]) => !/gst/i.test(c)).map(([c, a]) => ['Marrowby Line', 'Nhava Sheva', 'Rotterdam', c, String(a)])],
  answer: { lines: lines.length, found, asked },
});
const FILES = [
  ...ORDINARY,
  gst('5% on freight and 18% on the rest', [...sea, ['GST', 8600]]),
  gst('the same in two lines', [...sea, ['GST 5%', 5000], ['GST 18%', 3600]]),
  gst('the same as CGST and SGST', [['Ocean freight', 100000], ['Terminal handling', 20000], ['CGST 2.5%', 2500], ['SGST 2.5%', 2500], ['CGST 9%', 1800], ['SGST 9%', 1800]]),
  gst('more local charges than freight', [['Ocean freight', 20000], ['Terminal handling', 60000], ['GST', 11800]]),
  gst('28% on everything', [...sea, ['GST', 33600]], [['G-1', 'gst', 12000]]),
  gst('tax that fits nothing', [...sea, ['GST', 12000]], [], [['G-1', 3400]]),
];
const amount = (s: string) => Number(/([\d,]+(?:\.\d+)?)/.exec(s)![1].replace(/,/g, ''));

for (const o of FILES)
  test(o.name, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(url);
    await page.getByLabel('Carrier invoices file').setInputFiles(csvRows('bills.csv', o.invoices));
    await expect(page.getByTestId('understood-1')).toContainText('invoice');
    await page.getByLabel('Rate cards and contracts file').setInputFiles(csvRows('rates.csv', o.rates));
    await expect(page.getByTestId('understood-2')).toContainText('rate');
    const run = page.getByRole('button', { name: 'Check my invoices' });
    const ask = page.getByTestId('lists-all');
    await expect(run.or(ask).first()).toBeVisible();
    if (await ask.isVisible()) await ask.getByRole('button', { name: o.listsAll === 'yes' ? 'Yes' : 'Not sure', exact: true }).click();
    await run.click();
    const report = page.getByTestId('prospect-report');
    const held = page.getByTestId('check-held');
    await expect(report.or(held)).toBeVisible();
    if (o.answer.withheld) {
      await expect(held).toContainText(o.answer.withheld);
      await expect(held).not.toContainText('₹');
    } else {
      // a row's cells: carrier and invoice, reference and charge, billed, to ask about, evidence
      const cells = (table: string, n: number) => report.getByRole('table', { name: table }).locator('tbody tr').evaluateAll((rows, i) => rows.map((r) => [...r.children].at(i)!.textContent ?? ''), n);
      expect((await cells('Findings', 3)).map(amount).sort(), 'to ask about').toEqual(o.answer.found.map((f) => Math.round(f[2])).sort()); // shown in whole rupees
      const asked = o.answer.asked ?? [];
      expect((await cells('Also worth a look', -1)).map((x) => (x ? amount(x) : 0)).sort(), 'also worth a look').toEqual(asked.map((a) => a[1]).sort());
      const head = page.getByTestId('prospect-headline');
      // where no line could be held to a rate, finding nothing is not said as good news
      if (!o.answer.found.length) await expect(head).toContainText(asked.length ? /No clear mistake was found|No line could be compared with the rates you gave/ : /Nothing to ask about was found|No line could be compared with the rates you gave/);
      if (asked.length) await expect(head).toContainText('also worth a look, below');
      if (o.answer.notChecked?.length) await expect(head).toContainText('was not checked');
    }
    const text = await report.or(held).innerText();
    expect(text.match(/recoverabl|recovery|the contract|prospect|undefined|NaN|\b1 (invoices|lines|carriers)\b/i)?.[0], 'words that do not belong').toBeUndefined();
    expect(errors).toEqual([]);
  });
