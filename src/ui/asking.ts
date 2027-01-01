// The report in the words of the public invoice check (#1621): a finding is a question for the carrier, not money owed. The app's
// audit for a prospect keeps its own words. The same words go on the page, in its print and in the Excel file.
import { money } from '@/kernel/audit';
import { reportSheets, type Finding, type FindingKind, type ProspectReport, type ReportWords } from '@/kernel/prospect';
import type { SheetSpec } from '@/kernel/sheets';

const LABEL: Record<Exclude<FindingKind, 'duplicate'>, string> = {
  rate: 'Freight above the agreed rate',
  surcharge: 'Extra charge above the agreed amount',
  nobasis: 'Extra charge not in the agreed rates',
  time: 'Waiting or storage charged beyond what the dates show',
  gst: 'GST that does not fit',
  arithmetic: 'Invoice total that does not add up',
};
/** What a finding is called. The three ways to be billed twice are told apart by the evidence the audit gives. */
export function askTitle(f: Pick<Finding, 'kind' | 'evidence'>): string {
  if (f.kind !== 'duplicate') return LABEL[f.kind];
  if (/^The same line /.test(f.evidence)) return 'Line billed twice';
  if (/^Already billed on invoice /.test(f.evidence)) return 'Billed on two invoices';
  return 'Invoice sent twice';
}

const SAID: [RegExp, string][] = [
  [/Each line the contract shows was billed above what it supports, with the evidence\./g, 'Each line to ask the carrier about, with the evidence.'],
  [/No contract basis for (“[^”]*”)/g, '$1 is not in the agreed rates'],
  [/The recoverable amount is what the rate cards and the invoices themselves support\./g, 'The amount to ask about comes from the rates you gave and the invoices themselves.'],
  [/recoverable amount/g, 'amount to ask about'],
  [/(Recoverable|To ask about) on the contract/g, 'To ask about'],
  [/Recoverable/g, 'To ask about'],
  [/Recovery summary/g, 'Summary'],
  [/Worth asking about, not added above/g, 'Also worth a look, not added above'],
  [/^Worth asking about$/g, 'Also worth a look'],
  [/Contract amount/g, 'Agreed amount'],
  [/Charges the contract does not allow assume the rate sheet lists every charge the contract allows/g, 'Extra charges not in the agreed rates assume your rates list every charge you agreed'],
  [/the rate sheet listing every allowed charge/g, 'your rates listing every charge you agreed'],
  [/The rate sheet being complete/g, 'Your rates listing every charge'],
  [/The contract or the invoice/g, 'The agreed rates or the invoice'],
  [/billed below the contract/g, 'billed below the agreed rate'],
  [/against the contract/g, 'against the rates you gave'],
  [/the contract supports/g, 'the agreed rates give'],
  [/the contract allows/g, 'you agreed'],
  [/No contract rate/g, 'No agreed rate'],
  [/\bcontract rate/g, 'agreed rate'],
  [/nothing is claimed back for them/g, 'nothing is asked for them'],
];
export const asking = (s: string) => SAID.reduce((a, [from, to]) => a.replace(from, to), s);

const WORDS: ReportWords = { amount: 'To ask about', theAmount: 'the amount to ask about', title: 'What to ask about' };
const n = (x: number) => x.toLocaleString('en-IN');
/** "2 of 3 lines have something to ask about": a count, not a rate, because it is about this person's own few files. */
export const askLines = (r: ProspectReport) => (!r.lineErrors.n ? { count: 'None', what: 'of the lines could be checked' } : { count: `${n(r.lineErrors.k)} of ${n(r.lineErrors.n)}`, what: `${r.unchecked.length ? 'checked lines' : 'lines'} ${r.lineErrors.k === 1 ? 'has' : 'have'} something to ask about` });

export const tested = (r: ProspectReport) => r.tested ?? { bills: r.counts.invoices, prices: 0, tax: 0, totals: 0, sums: 0, weights: 0, repeats: true };
const bills = (x: number) => `${n(x)} bill${x === 1 ? '' : 's'}`;
export const looked = (r: ProspectReport) => bills(tested(r).bills);
/** What was really tested, and on how many bills: nothing is named that the file did not let the check look at. */
export function testedOn(r: ProspectReport): { what: string; short: string; n: number }[] {
  const t = tested(r);
  return [
    // by the company's own entry number no bill can show twice, so that was not looked for
    { what: 'Billed twice', short: 'repeats', n: t.repeats ? t.bills : 0 },
    { what: 'Price against the agreed rate', short: 'prices', n: t.prices },
    { what: 'GST', short: 'tax', n: t.tax },
    { what: 'Bill total against its lines', short: 'totals', n: t.totals },
    { what: 'Quantity times rate', short: 'quantity times rate', n: t.sums },
    { what: 'Weight times rate', short: 'weight times rate', n: t.weights },
  ].filter((x) => x.n > 0);
}
const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] ?? '');
export const testedShort = (r: ProspectReport) => (testedOn(r).length ? `for ${and(testedOn(r).map((x) => x.short))}` : 'nothing in them could be tested');
const wasTested = (r: ProspectReport) => `${looked(r)} ${tested(r).bills === 1 ? 'was' : 'were'} looked at${testedOn(r).length ? ' for ' : ', and nothing in them could be tested'}${and(testedOn(r).map((x) => (x.n === tested(r).bills ? x.short : `${x.short} (on ${n(x.n)})`)))}`;
/** What was found, in two or three words, when there is no amount to ask about. The audit says in `cannotSay` when that is no clean bill of health. */
export const nothingFound = (r: ProspectReport, rates: boolean) => (r.queries.length || !rates ? 'No clear mistake' : r.cannotSay ? 'No price checked' : 'Nothing to ask about');

/** With no rates given, no line was held to a price, and the notes say what was done instead. */
export function withoutRates(r: ProspectReport): ProspectReport {
  const NONE = 'No agreed rates were given, so the price was not compared';
  const reason = (s: string) => (/^No rate card\b|^Your rate file\b/.test(s) ? NONE : s);
  const by = new Map<string, { reason: string; n: number; inr: number }>();
  for (const u of r.uncheckedByReason) {
    const x = by.get(reason(u.reason)) ?? { reason: reason(u.reason), n: 0, inr: 0 };
    by.set(x.reason, { ...x, n: x.n + u.n, inr: x.inr + u.inr });
  }
  return {
    ...r,
    unchecked: r.unchecked.map((u) => ({ ...u, reason: reason(u.reason) })),
    uncheckedByReason: [...by.values()].sort((a, b) => b.inr - a.inr),
    // the notes on how prices are held to the rates are about something that was not done
    assumptions: r.assumptions.filter((a) => !/^The (recoverable )?amounts? (is|are) what the rate cards|^Charges the contract does not allow assume/.test(a)),
    coverage: [`${n(r.counts.lines)} invoice line${r.counts.lines === 1 ? '' : 's'} on ${bills(r.counts.invoices)} from ${n(r.counts.carriers)} carrier${r.counts.carriers === 1 ? '' : 's'}.`, `The ${wasTested(r)}. No agreed rates were given, so no price was compared.`, ...r.coverage.slice(2)],
  };
}

/** The first line. It says the same as the four figures under it: with rates, what was not checked stands beside the amount; without, what was looked at. */
export function askHeadline(r: ProspectReport, rates: boolean): string {
  const billed = money(Math.round(r.billedInr), 'INR');
  const look = r.queries.length;
  const also = look ? ` ${n(look)} thing${look === 1 ? ' is' : 's are'} also worth a look, below.` : '';
  const found = r.recoverableInr > 0 ? `${money(Math.round(r.recoverableInr), 'INR')} to ask about, out of ${billed} billed` : '';
  const none = 'No agreed rates were given, so no price was compared.';
  if (!rates) return found ? `${found}. The ${wasTested(r)}. ${none}${also}` : `No clear mistake was found in the ${billed} billed. ${none} ${r.cannotSay ?? 'This doesn’t say the prices are right.'}${also}`;
  const not = r.uncheckedInr > 0 ? ` ${money(Math.round(r.uncheckedInr), 'INR')} was not checked.` : '';
  if (!found && r.cannotSay) return `${r.cannotSay}${not}${also}`;
  return `${found || `${look ? 'No clear mistake' : 'Nothing to ask about'} was found in the ${billed} billed`}, compared with the rates you gave.${not}${also}`;
}

/** Findings by what they are called here, the largest amount first. */
export function askKinds(findings: readonly Finding[]): { kind: FindingKind; label: string; n: number; inr: number }[] {
  const by = new Map<string, { kind: FindingKind; label: string; n: number; inr: number }>();
  for (const f of findings) {
    const label = askTitle(f);
    const x = by.get(label) ?? { kind: f.kind, label, n: 0, inr: 0 };
    by.set(label, { ...x, n: x.n + 1, inr: x.inr + f.recoverableInr });
  }
  return [...by.values()].sort((a, b) => b.inr - a.inr);
}

/** The Excel file in the same words. */
export function askSheets(r: ProspectReport, who: string, from?: Record<number, string>, limits: readonly string[] = [], rates = true): SheetSpec[] {
  const lines = rates ? askLines(r) : { count: looked(r), what: `looked at ${testedShort(r)}` };
  // without rates no price was compared, so no row may say that lines were checked against them
  const named = (row: Record<string, unknown>) => (rates ? row : row.item === 'Not checked (see that sheet)' ? { ...row, item: 'Prices not compared (see that sheet)' } : row);
  const mine = { ...r, byKind: askKinds(r.findings), assumptions: [...testedOn(r).map((x) => `Checked, ${x.what.toLowerCase().replace(/^gst/, 'GST')}: ${n(x.n)} of ${bills(tested(r).bills)}`), ...r.assumptions, ...limits.map((l) => `Not looked at: ${l}`)] };
  const own = (s: SheetSpec): SheetSpec => {
    if (rates) return s;
    // the page shows no agreed amount and compares no price, and neither does the file
    const columns = s.columns.filter((c) => c.key !== 'expected').map((c) => (c.key === 'reason' ? { ...c, label: 'Why' } : c));
    if (s.title !== 'Not checked') return { ...s, columns, rows: s.rows.map((x) => ('basis' in x ? { ...x, basis: 'The invoices themselves' } : x)) };
    return { ...s, columns, title: 'Prices not compared', note: 'Lines whose price was not compared, and why.' };
  };
  return reportSheets(mine, who, from, WORDS).map(own).map((s, i) => ({
    ...s,
    title: asking(s.title),
    note: asking((s.note ?? '').replace(/^Invoice audit for , /, 'Invoice audit, ').replace(/Lines with a finding: .*$/, `${lines.count} ${lines.what}.`)),
    columns: s.columns.map((c) => ({ ...c, label: asking(c.label) })),
    rows: s.rows.filter((row) => rates || !/^Checked against the contract$|of which rests on the rate sheet/.test(String(row.item))).map(named).map((row, k) => ({ ...Object.fromEntries(Object.entries(row).map(([key, v]) => [key, typeof v === 'string' && key !== 'id' ? asking(v) : v])), ...(i === 1 ? { kind: askTitle(r.findings[k]) } : {}) })),
  }));
}
