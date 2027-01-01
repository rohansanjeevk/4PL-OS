// What a file is, when it is not a list of bills (#1636). Asking a person for a bill number column in an estimate or a ledger sends
// them looking for something that is not there, so the check says what the file looks like and which one to bring instead.

export interface NotBills {
  /** "a ledger", as in "This looks like a ledger" */
  looksLike: string;
  why: string;
  bring: string;
}
const REGISTER = 'In Tally, export the Purchase Register with the supplier invoice number. In SAP, export the vendor line items (FBL1N). Any list with the carrier, bill number, date and amount works too.';
const text = (r: string[] | undefined) => ` ${(r ?? []).join(' ').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim()} `;
const filled = (r: string[] | undefined) => (r ?? []).filter((c) => String(c ?? '').trim()).length;

/**
 * Judged by the title lines and the headings only: a bill may well mention an estimate in its description. `missing` is how many of the
 * columns every bill has were not found.
 */
export function notBills(rows: string[][], missing: number): NotBills | undefined {
  const at = rows.findIndex((r) => filled(r) >= 3);
  const title = rows.slice(0, Math.max(0, at)).map(text).join('');
  const heads = text(rows[Math.max(0, at)]);
  const said = (re: RegExp) => re.test(title) || re.test(heads);
  if (/ (estimate|estimated cost|quotation|quote|proforma|pro forma|budget|cost sheet) /.test(title) || / (estimate|quotation|quote|proforma|pro forma) (no|number|date|ref|amount|value) /.test(heads))
    return { looksLike: 'an estimate or a quotation', why: 'It says what something may cost, not what was billed.', bring: REGISTER };
  if (!missing) return undefined;
  if (said(/ (statement of account|account statement|outstanding|ageing|aging|0 30|31 60|overdue|days overdue|opening balance as on) /))
    return { looksLike: 'a statement of account', why: 'It gives what is owed in all, and not each bill with its number, date and amount.', bring: `Ask the carrier for the bills behind it, or bring your own list. ${REGISTER}` };
  if (said(/ (bank statement|withdrawal|deposit|utr|chq no|cheque no) /)) return { looksLike: 'a bank statement', why: 'It lists payments, not bills.', bring: REGISTER };
  if ((/ debit /.test(heads) && / credit /.test(heads)) || (/ balance /.test(heads) && / (particulars|narration|description) /.test(heads)) || / (ledger|ledger account) /.test(title))
    return { looksLike: 'a ledger', why: 'It has debits and credits, but no supplier bill numbers to check.', bring: REGISTER };
  return undefined;
}
export const notBillsText = (x: NotBills) => `This looks like ${x.looksLike}. ${x.why} ${x.bring}`;
