// What in a file argues against taking a bill for one sent twice (#1636), worked out from the file's own rows before any column is
// chosen: an entry that says it is cancelled, void or a credit, one that could not be used, and a minus. A person may choose another
// amount or number column and the file is read again, but these rows are the same rows, so no choice can lose the doubt.
import { cellNum, moneyColumns } from './prospectwide';

/** Words on a row that say it may not be what it seems: taken back, put right, credited, or only part of a bill. */
export const SECOND_THOUGHT = /\b(?:cancel\w*|revers\w*|void\w*|revis\w*|correct(?:ed|ion|s)\w*|amend\w*|replac\w*|re-?issue\w*|wrongly|by mistake|duplicate entry|part (?:bill|payment|shipment|invoice)|balance (?:bill|amount|payment)|instal\w*|supplementary|storno|contra entry|refund\w*|written off|write off|credit (?:note|memo)|crnote|cr\.? note|credited)\b/i;
/** One word in a cell by itself, or a document type's code; on most rows it is the side of the ledger or the terms, and says nothing. */
const ALONE = /^(?:credit|cr\.?|cn|c\/n|crn|kg|rg|contra|deleted?|rejected?|null|nullified)$/i;
/** An entry of the ledger that is no bill, and takes none back unless it is for the very amount. */
const NO_BILL = /\b(?:tds|tcs|payments?|paid|receipts?|neft|rtgs|imps|cheque|chq|(?:opening|closing) balance|balance [bc]\/[fd]|brought forward|carried forward|advance|round(?:ing|ed)? off)\b/i;
const TOTAL_ROW = /^(?:sub[ -]*total|grand total|total)\s*:?$/i;

export interface DoubtRow {
  row: number;
  why: string;
}
interface Entry extends DoubtRow {
  /** blank when the row names no carrier: then it may be anyone's */
  carrier: string;
  amounts: number[];
  ids: Set<string>;
  /** counts only for a bill of exactly its amount */
  exact: boolean;
}
/** A number without what people change when they type it again: AB/07/0031 and AB-07-31 are one. */
export const canon = (x: string) => (x.toLowerCase().match(/[a-z]+|\d+/g) ?? []).map((w) => w.replace(/^0+(?=\d)/, '')).join(' ');
const idsIn = (cell: string) => [canon(cell), ...(cell.match(/[a-z0-9][\w/.-]*\d[\w/-]*/gi) ?? []).filter((x) => x.length > 2).map(canon)].filter(Boolean);

/**
 * `auto` is the columns found by the file's own headings, and never what a person chose. `unused` are the rows the present reading
 * could not use, on top of those no reading could.
 */
export function doubtsIn(rows: string[][], headers: string[], records: { row: number }[], auto: Record<string, string>, readDate: (s: string) => number | null | undefined, unused: Set<number>, carrierKey: (s: string) => string): { near: (row: number, number: string) => DoubtRow[] } {
  const at = (key: string) => (auto[key] ? headers.indexOf(auto[key]) : -1);
  const cell = (row: number, j: number) => (j < 0 ? '' : String(rows[row - 1]?.[j] ?? '').trim());
  const width = Math.max(headers.length, ...records.slice(0, 50).map((x) => rows[x.row - 1]?.length ?? 0));
  const number = at('invoice'), carrier = at('carrier'), date = at('date'), amount = at('amount') >= 0 ? at('amount') : at('total');
  const money = moneyColumns(rows, records.map((x) => x.row), Array.from({ length: width }, (_, j) => headers[j] ?? '')).filter((j) => j !== number && j !== date && j !== carrier);
  const cols = Array.from({ length: width }, (_, j) => j);
  const text = cols.filter((j) => !money.includes(j));
  const alone = text.filter((j) => records.filter((x) => ALONE.test(cell(x.row, j))).length * 2 < records.length);
  // on a list of what is owed the bills are the minus entries, and a plus is what takes one back
  const back = new Map(money.map((j) => { const v = records.map((x) => cellNum(cell(x.row, j))).filter((x) => Number.isFinite(x) && x); return [j, v.filter((x) => x < 0).length * 2 > v.length ? 1 : -1] as const; }));
  const signed = new Set(money.filter((j) => records.some((x) => cellNum(cell(x.row, j)) < 0)));
  const amountsOf = (row: number) => money.map((j) => Math.abs(cellNum(cell(row, j)))).filter((x) => Number.isFinite(x) && x > 0);
  // a discount is one line of its bill, and takes nothing back but what is on that bill: no line there is its opposite, and the bill is still one
  const billOf = (row: number) => `${cell(row, carrier)}|${canon(cell(row, number))}`;
  const bills = new Map<string, number[]>();
  for (const { row } of records) if (cell(row, number)) bills.set(billOf(row), [...(bills.get(billOf(row)) ?? []), row]);
  const inside = (row: number, j: number) => {
    const v = (cell(row, number) ? (bills.get(billOf(row)) ?? []) : []).filter((x) => x !== row).map((x) => cellNum(cell(x, j)) || 0), a = cellNum(cell(row, j));
    return v.length > 0 && !v.some((x) => Math.abs(x + a) <= Math.abs(a) * 0.05) && Math.sign(v.reduce((s, x) => s + x, a)) === -Math.sign(a);
  };
  const entries: Entry[] = [];
  for (const { row } of records) {
    const cells = cols.map((j) => cell(row, j));
    const said = cols.map((j) => SECOND_THOUGHT.exec(cells[j])?.[0]).find(Boolean) ?? alone.map((j) => ALONE.exec(cells[j])?.[0]).find(Boolean);
    const total = !said && cells.some((c) => TOTAL_ROW.test(c));
    const broken = !total && (unused.has(row) || (number >= 0 && !cells[number]) || (carrier >= 0 && !cells[carrier]) || (date >= 0 && readDate(cells[date]) == null) || (amount >= 0 && !Number.isFinite(cells[amount] ? cellNum(cells[amount]) : NaN)));
    const minus = !total && money.some((j) => signed.has(j) && Math.sign(cellNum(cells[j]) || 0) === back.get(j) && !inside(row, j));
    if (!said && !broken && !minus) continue;
    const exact = !said && cells.some((c) => NO_BILL.test(c));
    entries.push({ row, exact, why: said ? `row ${row} says “${said}”` : broken ? `row ${row} of the file belongs with it and could not be read` : `row ${row} is an entry the other way`, carrier: cells[carrier] ? carrierKey(cells[carrier]) : '', amounts: amountsOf(row), ids: new Set(exact ? [canon(cells[number] ?? '')].filter(Boolean) : text.filter((j) => j !== date && j !== carrier).flatMap((j) => idsIn(cells[j] ?? ''))) });
  }
  const sorted = new Map<string, { amount: number; e: Entry }[]>();
  const byId = new Map<string, Entry[]>();
  for (const e of entries) {
    for (const a of e.amounts) sorted.set(e.carrier, [...(sorted.get(e.carrier) ?? []), { amount: a, e }]);
    for (const id of e.ids) byId.set(id, [...(byId.get(id) ?? []), e]);
  }
  for (const list of sorted.values()) list.sort((a, b) => a.amount - b.amount);
  return {
    near: (row, no) => {
      const mine = cell(row, carrier) ? carrierKey(cell(row, carrier)) : '';
      const out = new Map<number, DoubtRow>();
      const add = (e: Entry) => out.set(e.row, { row: e.row, why: e.why });
      for (const e of [...new Set([canon(no), canon(cell(row, number))])].flatMap((id) => (id ? (byId.get(id) ?? []) : []))) if (!e.carrier || !mine || e.carrier === mine) add(e);
      const amounts = amountsOf(row);
      // what the bill comes to, with and without its tax: the amount read, and the largest on the row
      const whole = [Math.abs(cellNum(cell(row, amount))), Math.max(0, ...amounts)];
      for (const key of new Set(mine ? [mine, ''] : sorted.keys())) {
        const list = sorted.get(key) ?? [];
        for (const a of amounts) {
          let lo = 0, hi = list.length;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].amount < a * 0.95) lo = mid + 1; else hi = mid; }
          for (; lo < list.length && list[lo].amount <= a * 1.05; lo++) if (!list[lo].e.exact || whole.some((x) => Math.abs(x - list[lo].amount) <= 1)) add(list[lo].e);
        }
      }
      return [...out.values()].sort((a, b) => a.row - b.row);
    },
  };
}
