// A bill taken back in the file must not be claimed as sent twice, whichever columns a person chooses (#1636). Every choice of amount,
// total, charge, number and date is gone through for each way an entry can take one back. Every file here is made up.
import { auditProspect, prospectColumns, readProspectInvoices } from '../../src/kernel/prospect';
import { done, ok } from './_ok';

const t = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()));
const S = 'Heronsgate Haulage';
const audit = (file: string[][], map: Record<string, string>) => {
  const read = readProspectInvoices(file, map, { bills: true });
  return { read, r: auditProspect({ lines: read.items, rates: [], legs: [], simulated: false, files: [] }, Date.UTC(2027, 0, 1)) };
};
const first = (file: string[][]) => audit(file, prospectColumns(file, 'invoices').map);
/** Every reading of a file by every choice of these columns, "not in the file" among them: how many read, and those that claim a repeat. */
const everyWay = (file: string[][]) => {
  const { headers, map } = prospectColumns(file, 'invoices');
  const any = ['', ...headers];
  const claims: string[] = [];
  let read = 0;
  const dates = headers.filter((h) => /date/i.test(h));
  const ways = [
    ...headers.flatMap((amount) => any.flatMap((charge) => headers.map((invoice) => ({ amount, charge, invoice })))),
    ...headers.flatMap((amount) => any.flatMap((total) => dates.map((date) => ({ amount, total, date })))),
    ...headers.flatMap((invoice) => any.flatMap((total) => dates.map((date) => ({ invoice, total, date, charge: '' })))),
  ];
  for (const way of ways) {
    const chosen = { ...map, ...way };
    const x = audit(file, chosen);
    if (x.read.items.length) read++;
    const repeats = x.r.findings.filter((f) => f.kind === 'duplicate');
    if (repeats.length) claims.push(`${JSON.stringify(way)}: ${repeats.map((f) => `${f.invoice} ${f.recoverable}`).join()}`);
  }
  return { read, claims };
};

const head = 'Supplier|Bill No|Voucher No|Bill Date|Entry Date|Freight|GST|Total|Narration';
const bill = (v: string, no: string, day: string, net: string, tax: string, total: string, text = '') => `${S}|${no}|${v}|${day}/11/2026|${day}/11/2026|${net}|${tax}|${total}|${text}`;
const one = bill('V1', '5', '02', '200', '10', '210'), again = bill('V3', '5', '06', '200', '10', '210'), other = bill('V4', '6', '07', '900', '45', '945');
const backs: [string, string][] = [
  ['void, no bill number, typed as a plus', bill('V2', '', '04', '200', '10', '210', 'void')],
  ['void, with the bill’s number', bill('V2', '5', '04', '200', '10', '210', 'VOID')],
  ['cancelled under a number of its own', bill('V2', '77', '04', '200', '10', '210', 'Cancelled')],
  ['a reversal as a minus', bill('V2', '5', '04', '-200', '-10', '-210', 'Reversal of V1')],
  ['a minus with no words', bill('V2', 'R5', '04', '-200', '-10', '-210')],
  ['a minus total only', bill('V2', '', '04', '200', '10', '-210')],
  ['a credit note as a plus', bill('V2', 'CR9', '04', '200', '10', '210', 'Credit note')],
  ['a revised bill', bill('V2', '5A', '04', '205', '10.25', '215.25', 'Revised')],
  ['the whole amount, and no tax beside it', bill('V2', '', '04', '', '', '210', 'void')],
  ['no supplier', bill('V2', '', '04', '200', '10', '210', 'void').replace(S, '')],
  ['a date that can’t be read', bill('V2', '5', '04', '200', '10', '210').replace('04/11/2026|04/11/2026', '?|?')],
  ['the word where the amount goes', bill('V2', '5', '04', 'void', '', '210')],
];
for (const [name, back] of backs) {
  const file = t([head, one, back, again, other].join('\n'));
  const x = everyWay(file);
  ok(`${name}: no choice of columns claims it (${x.read} readings)`, x.read > 80 && !x.claims.length, `${x.claims.length}: ${x.claims.slice(0, 3).join(' ; ')}`);
}

// ---- and what is really sent twice is still claimed ----
const real = first(t([head, one, again, other].join('\n')));
ok('with nothing against it the repeat is claimed', real.r.findings.length === 1 && real.r.recoverableInr === 210, JSON.stringify(real.r.queries));
ok('and every row of it is read, though nobody filled in the narration', !real.read.errors.length && real.read.items.length === 6, JSON.stringify(real.read.errors));
const used = first(t([head, one, bill('V2', '5', '04', '-200', '-10', '-210', 'Reversal'), again, bill('V5', '5', '08', '200', '10', '210'), other].join('\n')));
ok('a reversal that has taken its bill back is used up, and a third bill is a repeat', used.r.recoverableInr === 210, JSON.stringify(used.r.queries));
const far = first(t([head, one, again, bill('V2', '77', '04', '900', '45', '945', 'void'), other].join('\n')));
ok('a cancelled bill of another size argues against nothing', far.r.recoverableInr === 210, JSON.stringify(far.r.queries));
const theirs = first(t([head, one, again, bill('V2', '77', '04', '200', '10', '210', 'void').replace(S, 'Larkspur Roadlines'), other].join('\n')));
ok('nor does one of another carrier', theirs.r.recoverableInr === 210, JSON.stringify(theirs.r.queries));
const discount = first(t(['Supplier|Bill No|Bill Date|Particulars|Amount', ...['02', '06'].flatMap((d) => [`${S}|5|${d}/11/2026|Freight|700`, `${S}|5|${d}/11/2026|Fuel|200`]), `${S}|8|07/11/2026|Freight|900`, `${S}|8|07/11/2026|Discount|-200`].join('\n')));
ok('nor does a discount inside another bill', discount.r.findings.some((f) => f.invoice === '5' && f.recoverable === 900), JSON.stringify(discount.r.queries));
done();
