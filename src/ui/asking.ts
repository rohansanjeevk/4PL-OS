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

/** The first line. What was not checked stands beside the amount whenever there is any. */
export function askHeadline(r: ProspectReport, rates: boolean): string {
  const billed = money(Math.round(r.billedInr), 'INR');
  const look = r.queries.length;
  const amount = r.recoverableInr > 0 ? `${money(Math.round(r.recoverableInr), 'INR')} to ask about, out of ${billed} billed` : look ? `No clear mistake was found in the ${billed} billed` : `Nothing to ask about was found in the ${billed} billed`;
  const how = rates ? ', compared with the rates you gave.' : '. No agreed rates were given, so this is only what the invoices show by themselves: charges billed twice, sums that do not add up and tax that does not fit. No price was compared.';
  return `${amount}${how}${r.uncheckedInr > 0 ? ` ${money(Math.round(r.uncheckedInr), 'INR')} was not checked.` : ''}${look ? ` ${n(look)} thing${look === 1 ? ' is' : 's are'} also worth a look, below.` : ''}`;
}

/** Findings by what they are called here, the largest amount first. */
export function askKinds(findings: readonly Finding[]): { label: string; n: number; inr: number }[] {
  const by = new Map<string, { label: string; n: number; inr: number }>();
  for (const f of findings) {
    const label = askTitle(f);
    const x = by.get(label) ?? { label, n: 0, inr: 0 };
    by.set(label, { label, n: x.n + 1, inr: x.inr + f.recoverableInr });
  }
  return [...by.values()].sort((a, b) => b.inr - a.inr);
}

/** The Excel file in the same words. */
export function askSheets(r: ProspectReport, who: string, from?: Record<number, string>, limits: readonly string[] = []): SheetSpec[] {
  const lines = askLines(r);
  const mine = { ...r, byKind: askKinds(r.findings).map((k) => ({ ...k, kind: 'rate' as const })), assumptions: [...r.assumptions, ...limits.map((l) => `Not looked at: ${l}`)] };
  return reportSheets(mine, who, from, WORDS).map((s, i) => ({
    ...s,
    title: asking(s.title),
    note: asking((s.note ?? '').replace(/^Invoice audit for , /, 'Invoice audit, ').replace(/Lines with a finding: .*$/, `${lines.count} ${lines.what}.`)),
    columns: s.columns.map((c) => ({ ...c, label: asking(c.label) })),
    rows: s.rows.map((row, k) => ({ ...Object.fromEntries(Object.entries(row).map(([key, v]) => [key, typeof v === 'string' && key !== 'id' ? asking(v) : v])), ...(i === 1 ? { kind: askTitle(r.findings[k]) } : {}) })),
  }));
}
