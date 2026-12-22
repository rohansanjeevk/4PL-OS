/** Tally XML practice interchange. This is a deliberately small accounting subset, not a live connector. */
export interface TallyLedger { name: string; parent: string }
export interface TallyLine { ledger: string; amount: string }
export interface TallyVoucher { date: string; type: string; number: string; party: string; narration: string; lines: TallyLine[] }
export interface TallyBook { ledgers: TallyLedger[]; vouchers: TallyVoucher[] }
export interface TallyRead { book: TallyBook; refused: { kind: string; index: number; reason: string }[]; error?: string }
const empty = (): TallyBook => ({ ledgers: [], vouchers: [] });
const text = (el: Element, tag: string) => Array.from(el.children).find(c => c.tagName.toUpperCase() === tag)?.textContent?.trim() ?? '';
const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const money = (s: string) => /^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,2})?$/.test(s);
const validDate = (s: string) => { if (!/^\d{8}$/.test(s)) return false; const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8); const dt = new Date(Date.UTC(y, m - 1, d)); return y >= 1900 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; };
const nonempty = (s: string) => !!s.trim() && s.length <= 500;
/** No DTDs/entities or large files. Only explicit sandbox callers can use this source. */
export function readTallyXml(xml: string, live: boolean): TallyRead {
  const result: TallyRead = { book: empty(), refused: [] };
  if (live !== false) return { ...result, error: 'Tally practice files are available only in the sandbox.' };
  if (xml.length > 2_000_000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return { ...result, error: 'File too large or contains a DTD or entity declaration.' };
  if (typeof DOMParser === 'undefined') return { ...result, error: 'XML parser unavailable.' };
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror') || doc.documentElement.tagName.toUpperCase() !== 'ENVELOPE') return { ...result, error: 'Invalid Tally XML envelope.' };
  const nodes = Array.from(doc.querySelectorAll('TALLYMESSAGE > LEDGER, TALLYMESSAGE > VOUCHER'));
  nodes.forEach((el, index) => {
    const kind = el.tagName.toUpperCase();
    const refuse = (reason: string) => result.refused.push({ kind, index: index + 1, reason });
    if (kind === 'LEDGER') {
      const name = el.getAttribute('NAME')?.trim() || text(el, 'NAME'), parent = text(el, 'PARENT');
      if (!nonempty(name) || !nonempty(parent)) return refuse('Ledger needs a name and parent.');
      result.book.ledgers.push({ name, parent });
    } else {
      const date = text(el, 'DATE'), type = text(el, 'VOUCHERTYPENAME') || el.getAttribute('VCHTYPE')?.trim() || '', number = text(el, 'VOUCHERNUMBER');
      const party = text(el, 'PARTYLEDGERNAME'), narration = text(el, 'NARRATION');
      const entries = Array.from(el.children).filter(c => ['ALLLEDGERENTRIES.LIST', 'LEDGERENTRIES.LIST'].includes(c.tagName.toUpperCase()));
      const lines = entries.map(e => ({ ledger: text(e, 'LEDGERNAME'), amount: text(e, 'AMOUNT') }));
      if (!validDate(date) || !nonempty(type) || !nonempty(number) || !lines.length || lines.some(l => !nonempty(l.ledger) || !money(l.amount))) return refuse('Voucher needs a valid date, type, number and ledger amounts in plain decimal rupees.');
      result.book.vouchers.push({ date, type, number, party, narration, lines });
    }
  });
  if (!nodes.length) result.error = 'No Tally voucher or ledger records found.';
  return result;
}
/** Generates practice data only. It never connects to Tally or writes to the event log. */
export function writeTallyXml(book: TallyBook, live: boolean): { ledgers: string; vouchers: string } {
  if (live !== false) throw new Error('Tally practice files are available only in the sandbox.');
  const x = escapeXml;
  const ledgers = book.ledgers.map(l => { if (!nonempty(l.name) || !nonempty(l.parent)) throw new Error('Invalid ledger.'); return `<TALLYMESSAGE><LEDGER NAME="${x(l.name)}"><NAME>${x(l.name)}</NAME><PARENT>${x(l.parent)}</PARENT></LEDGER></TALLYMESSAGE>`; });
  const vouchers = book.vouchers.map(v => { if (!validDate(v.date) || !nonempty(v.type) || !nonempty(v.number) || !v.lines.length || v.lines.some(l => !nonempty(l.ledger) || !money(l.amount))) throw new Error('Invalid voucher.'); return `<TALLYMESSAGE><VOUCHER VCHTYPE="${x(v.type)}"><DATE>${v.date}</DATE><VOUCHERTYPENAME>${x(v.type)}</VOUCHERTYPENAME><VOUCHERNUMBER>${x(v.number)}</VOUCHERNUMBER><PARTYLEDGERNAME>${x(v.party)}</PARTYLEDGERNAME><NARRATION>${x(v.narration)}</NARRATION>${v.lines.map(l => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(l.ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${l.amount.startsWith('-') ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE><AMOUNT>${l.amount}</AMOUNT></ALLLEDGERENTRIES.LIST>`).join('')}</VOUCHER></TALLYMESSAGE>`; });
  const envelope = (report: string, records: string[]) => `<?xml version="1.0" encoding="UTF-8"?><!-- SIMULATED practice data: do not import into real books --><ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC><REQUESTDATA>${records.join('')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
  return { ledgers: envelope('All Masters', ledgers), vouchers: envelope('Vouchers', vouchers) };
}
