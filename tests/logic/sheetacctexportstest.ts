// Direct checks for the stable sheets and acctexport exports the worked-example tests do not import (#1126):
// above all the client-safe export rule — a client's workbook carries no revenue, cost, margin or other
// internal column, by key or by label, and none of those columns' values — plus the sheet helpers
// (missing fields, sheet numbers, party lookup, Excel serials, sheet and file names) and the accounting
// constants and small helpers (ledgers, bank and journal fields, IFSC/account shapes, preset and party
// ledger lookup, voucher sums, document date and entity).
import * as XLSX from 'xlsx';
import { ok, done } from './_ok';
import {
  NOTE_ROWS,
  SCORECARD_EVENT_FAMILY,
  clientSafe,
  exportColumns,
  fileName as sheetFileName,
  fromSerial,
  missingFields,
  partyByText,
  sheetName,
  sheetNum,
  toSerial,
  toWorkbook,
  type Col,
  type ColType,
  type Field,
  type RowError,
  type ScorecardEvent,
  type SheetMapping,
  type SheetSpec,
} from '../../src/kernel/sheets';
import {
  ACCOUNT_RE,
  ACCT_EVENT_FAMILY,
  BANK_FIELDS,
  BANK_FIELD_LABEL,
  BUILTIN_PRESETS,
  DATE_STYLES,
  DEFAULT_ACCT,
  DEFAULT_LEDGERS,
  IFSC_RE,
  JOURNAL_FIELDS,
  JOURNAL_FIELD_LABEL,
  JOURNAL_HEADER,
  LEDGER_KEYS,
  LEDGER_LABEL,
  VOUCHER_TYPE,
  carrierLedger,
  clientLedger,
  credits,
  debits,
  docDate,
  invoiceEntity,
  presetsOf,
  type AcctEvent,
  type BankField,
  type LedgerKey,
  type Voucher,
  type VoucherLine,
} from '../../src/kernel/acctexport';

const now = Date.UTC(2026, 11, 18, 9, 30);

// ---------- sheets: the client-safe rule ----------
const safeCols: Col[] = [
  { key: 'lane', label: 'Lane' },
  { key: 'shipments', label: 'Shipments', type: 'number' },
  { key: 'onTime', label: 'On time', type: 'percent' },
  { key: 'amount', label: 'Amount', type: 'money' },
  { key: 'rate', label: 'Rate', type: 'money' },
];
ok('ordinary client columns are client-safe', safeCols.every(clientSafe));
const internalWords = ['margin', 'revenue', 'profit', 'markup', 'mark-up', 'cost', 'buy rate', 'sell rate', 'spend', 'payable', 'accrual'];
ok(
  'every internal word in a column key makes it unsafe for a client',
  internalWords.every((w) => !clientSafe({ key: `lane_${w.replace(/[^a-z]/g, '')}`, label: 'Lane figure' }) || w.includes(' ')) &&
    internalWords.filter((w) => w.includes(' ')).every((w) => !clientSafe({ key: w, label: 'Lane figure' })),
);
ok(
  'every internal word in a column label makes it unsafe for a client, whatever the key',
  internalWords.every((w) => !clientSafe({ key: 'figure', label: `Lane ${w}` })),
);
ok(
  'the internal words match without case, inside longer names, and an internal flag alone is enough',
  !clientSafe({ key: 'REVENUE_INR', label: 'Figure' }) &&
    !clientSafe({ key: 'x', label: 'Gross Margin %' }) &&
    !clientSafe({ key: 'freightCostInr', label: 'Freight' }) &&
    !clientSafe({ key: 'notes', label: 'Notes', internal: true }),
);
const untouched: Col = { key: 'margin', label: 'Margin', internal: true };
clientSafe(untouched);
ok('clientSafe does not change the column it checks', untouched.key === 'margin' && untouched.label === 'Margin' && untouched.internal === true);

const mixedCols: Col[] = [
  { key: 'lane', label: 'Lane' },
  { key: 'revenue', label: 'Revenue', type: 'money' },
  { key: 'shipments', label: 'Shipments', type: 'number' },
  { key: 'costInr', label: 'Freight', type: 'money' },
  { key: 'x', label: 'Cost to serve', type: 'money' },
  { key: 'marginPct', label: 'Share', type: 'percent', internal: true },
  { key: 'notes', label: 'Notes', internal: true },
  { key: 'onTime', label: 'On time', type: 'percent' },
];
ok(
  'a client export keeps only the safe columns, in their original order',
  exportColumns({ audience: 'client', columns: mixedCols }).map((c) => c.key).join() === 'lane,shipments,onTime',
);
ok(
  'a carrier export drops internal columns but keeps its own money columns',
  exportColumns({ audience: 'carrier', columns: mixedCols }).map((c) => c.key).join() === 'lane,revenue,shipments,costInr,x,onTime',
);
ok('an internal export keeps every column', exportColumns({ audience: 'internal', columns: mixedCols }).length === mixedCols.length);
ok('choosing export columns does not change the caller\'s list', mixedCols.length === 8 && mixedCols[1].key === 'revenue');

const clientSpec: SheetSpec = {
  title: 'Lane figures',
  audience: 'client',
  simulated: false,
  columns: mixedCols,
  rows: [
    { lane: 'Shanghai to Nhava Sheva', revenue: 987654.32, shipments: 42, costInr: 876543.21, x: 765432.1, marginPct: 11.11, notes: 'SECRET-INTERNAL-NOTE', onTime: 91.5 },
    { lane: 'Chennai to Bengaluru', revenue: 654321.98, shipments: 7, costInr: 543210.87, x: 432109.76, marginPct: 9.99, notes: 'SECRET-SECOND-NOTE', onTime: 88 },
  ],
};
const clientWb = XLSX.read(XLSX.write(toWorkbook(XLSX, clientSpec, now), { type: 'array', bookType: 'xlsx' }), { type: 'array' });
const clientCells = XLSX.utils.sheet_to_json<unknown[]>(clientWb.Sheets[clientWb.SheetNames[0]], { header: 1, raw: true, blankrows: true, defval: null });
const clientText = JSON.stringify(clientCells);
ok(
  'a client workbook contains no revenue, cost or margin field, label or value',
  !/revenue|cost|margin|secret-internal|secret-second/i.test(clientText) &&
    ![987654.32, 876543.21, 765432.1, 11.11, 654321.98, 543210.87, 432109.76, 9.99].some((v) => clientText.includes(String(v))),
  clientText,
);
ok(
  'a client workbook still carries the safe columns and their values',
  clientText.includes('Lane') && clientText.includes('Shipments') && clientText.includes('On time') && clientText.includes('Shanghai to Nhava Sheva') && clientText.includes('42'),
  clientText,
);
const internalWb = toWorkbook(XLSX, { ...clientSpec, audience: 'internal' }, now);
const internalText = JSON.stringify(XLSX.utils.sheet_to_json<unknown[]>(internalWb.Sheets[internalWb.SheetNames[0]], { header: 1, raw: true, blankrows: true, defval: null }));
ok('the same figures do reach an internal workbook, so the client drop is the audience rule at work', /Revenue/.test(internalText) && internalText.includes('987654.32') && internalText.includes('SECRET-INTERNAL-NOTE'));

// ---------- sheets: import helpers ----------
const fields: Field[] = [
  { key: 'po', label: 'PO', required: true, aliases: ['po'] },
  { key: 'client', label: 'Client', required: true, aliases: ['client'] },
  { key: 'note', label: 'Note', aliases: ['note'] },
];
const mapping: SheetMapping = { po: 'PO number', client: '', note: '' };
ok('missingFields names the required fields with no column mapped, and only those', missingFields(mapping, fields).join() === 'Client');
ok('missingFields is empty when every required field is mapped', missingFields({ po: 'PO', client: 'Customer' }, fields).length === 0);
ok('missingFields reads a sheet kind as well as a field list', missingFields({}, 'orders').includes('PO') && missingFields({}, 'orders').includes('Weight kg') && !missingFields({}, 'orders').includes('SKU'));
const rowError: RowError = { row: 3, msg: 'bad row' };
ok('a row error carries its spreadsheet row and message', rowError.row === 3 && rowError.msg === 'bad row');

ok('sheetNum reads thousands separators, spaces and currency marks', sheetNum('1,234.50') === 1234.5 && sheetNum('₹ 2,000') === 2000 && sheetNum('$5') === 5 && sheetNum('10 USD') === 10 && sheetNum('-3.5') === -3.5);
ok('sheetNum is NaN when there is no number to read', Number.isNaN(sheetNum(undefined)) && Number.isNaN(sheetNum('')) && Number.isNaN(sheetNum('soon')));

ok('partyByText finds a carrier by name or code, without case or surrounding space', partyByText(' maersk ')?.id === 'MAEU' && partyByText('MAEU')?.name === 'Maersk');
ok('partyByText finds nothing for a blank, an unknown name or a warehouse', partyByText('') === undefined && partyByText('Nobody Freight') === undefined && partyByText('W3PL') === undefined && partyByText('Bhiwandi 3PL (contract)') === undefined);

// ---------- sheets: workbook helpers ----------
ok('Excel serials round-trip, and serial zero is 30 Dec 1899 UTC', fromSerial(toSerial(now)) === now && fromSerial(0) === Date.UTC(1899, 11, 30) && toSerial(Date.UTC(1899, 11, 30)) === 0 && toSerial(now + 864e5) - toSerial(now) === 1);
ok('four note rows sit above an exported table', NOTE_ROWS === 4);
ok('sheetName replaces the characters Excel forbids and trims', sheetName('Lanes: east/west? [2026]') === 'Lanes  east west   2026' && sheetName('  Lanes  ') === 'Lanes');
ok('sheetName caps at 31 characters and never returns an empty name', sheetName('x'.repeat(40)).length === 31 && sheetName('') === 'Sheet1' && sheetName('///') === 'Sheet1');
ok('a sheet file name is the title in lower-case words, the export date and .xlsx', sheetFileName('Lane Figures!', now) === 'lane-figures-2026-12-18.xlsx' && sheetFileName('  Rate cards (2026) ', now) === 'rate-cards-2026-2026-12-18.xlsx');
ok('a sheet file name falls back to export when the title has no letters or digits', sheetFileName('!!!', now) === 'export-2026-12-18.xlsx');
const colType: ColType = 'money';
ok('money is a column type', colType === 'money');
const scoreEvent: ScorecardEvent = { type: 'CARRIER_SCORECARD_IMPORTED', score: { id: 'rs:MAEU:2026-10-01:2026-12-31', partyId: 'MAEU', from: now, to: now + 864e5, source: 'scores.xlsx' } };
ok('the scorecard import event belongs to the reference family', SCORECARD_EVENT_FAMILY[scoreEvent.type] === 'reference' && Object.keys(SCORECARD_EVENT_FAMILY).length === 1);

// ---------- acctexport: ledgers and fields ----------
ok('there are twenty ledger keys, each once, sales first and payable last', LEDGER_KEYS.length === 20 && new Set(LEDGER_KEYS).size === 20 && LEDGER_KEYS[0] === 'sales' && LEDGER_KEYS[LEDGER_KEYS.length - 1] === 'payable');
ok('every ledger key has a label and a default ledger name', LEDGER_KEYS.every((k: LedgerKey) => LEDGER_LABEL[k].length > 0 && DEFAULT_LEDGERS[k].length > 0));
ok('the default settings start from the default ledgers, as their own copy', JSON.stringify(DEFAULT_ACCT.ledgers) === JSON.stringify(DEFAULT_LEDGERS) && DEFAULT_ACCT.ledgers !== DEFAULT_LEDGERS);
ok('the bank fields are the labelled fields, fixed text among them', BANK_FIELDS.join() === Object.keys(BANK_FIELD_LABEL).join() && BANK_FIELDS.length === 11 && BANK_FIELDS.includes('fixed' satisfies BankField) && BANK_FIELDS.every((f) => BANK_FIELD_LABEL[f].length > 0));
ok('the journal header is the twelve columns the journal file writes', JOURNAL_HEADER.join() === 'Date,Voucher type,Voucher,Ledger,Debit,Credit,GST head,GST rate %,SAC,Reference,Narration,Data');
ok('the journal fields are the labelled fields', JOURNAL_FIELDS.join() === Object.keys(JOURNAL_FIELD_LABEL).join() && JOURNAL_FIELDS.length === 19 && JOURNAL_FIELDS.every((f) => JOURNAL_FIELD_LABEL[f].length > 0));
ok('the journal date styles are the five offered, each once', DATE_STYLES.join() === 'DD/MM/YYYY,MM/DD/YYYY,YYYY-MM-DD,DD.MM.YYYY,YYYYMMDD' && new Set(DATE_STYLES).size === 5);
const acctEvent: AcctEvent = { type: 'ACCT_SETTINGS_SET', settings: DEFAULT_ACCT };
ok('both accounting events belong to the billing family', ACCT_EVENT_FAMILY[acctEvent.type] === 'billing' && ACCT_EVENT_FAMILY.ACCT_EXPORTED === 'billing' && Object.keys(ACCT_EVENT_FAMILY).length === 2);

ok('an IFSC is four letters, a zero, then six letters or digits', IFSC_RE.test('HDFC0001234') && IFSC_RE.test('SBIN0000001') && !IFSC_RE.test('hdfc0001234') && !IFSC_RE.test('HDFC1001234') && !IFSC_RE.test('HDFC000123'));
ok('a bank account number is 9 to 18 digits and nothing else', ACCOUNT_RE.test('123456789') && ACCOUNT_RE.test('123456789012345678') && !ACCOUNT_RE.test('12345678') && !ACCOUNT_RE.test('1234567890123456789') && !ACCOUNT_RE.test('1234 56789'));

// ---------- acctexport: presets and party ledgers ----------
const ownPreset = { id: 'mine', name: 'Mine', columns: [{ header: 'Amount', field: 'amount' as const }] };
const withOwn = { ...DEFAULT_ACCT, presets: [ownPreset] };
ok('presetsOf lists the built-in bank layouts first, then the team\'s own', presetsOf(withOwn).length === BUILTIN_PRESETS.length + 1 && presetsOf(withOwn)[0].id === BUILTIN_PRESETS[0].id && presetsOf(withOwn)[presetsOf(withOwn).length - 1].id === 'mine');
ok('presetsOf returns a new list and leaves the settings alone', presetsOf(withOwn) !== BUILTIN_PRESETS && withOwn.presets.length === 1 && presetsOf(DEFAULT_ACCT).length === BUILTIN_PRESETS.length);

const partySettings = { ...DEFAULT_ACCT, parties: { 'client:C1': 'Client One A/c', 'carrier:R1': 'Road One A/c' } };
ok('a client ledger is the name set for it, else the client name, else its id', clientLedger(partySettings, 'C1', 'Client One') === 'Client One A/c' && clientLedger(partySettings, 'C2', 'Client Two') === 'Client Two' && clientLedger(partySettings, 'C3') === 'C3');
ok('a carrier ledger is the name set for it, else the carrier name, else its id', carrierLedger(partySettings, 'R1', 'Road One') === 'Road One A/c' && carrierLedger(partySettings, 'R2', 'Road Two') === 'Road Two' && carrierLedger(partySettings, 'R3') === 'R3');
ok('client and carrier ledger names do not cross over', clientLedger(partySettings, 'R1', 'Road One') === 'Road One' && carrierLedger(partySettings, 'C1', 'Client One') === 'Client One');

// ---------- acctexport: vouchers and documents ----------
ok('each voucher kind has its Tally voucher type', VOUCHER_TYPE.sales === 'Sales' && VOUCHER_TYPE.credit === 'Credit Note' && VOUCHER_TYPE.purchase === 'Purchase' && VOUCHER_TYPE.payment === 'Payment' && Object.keys(VOUCHER_TYPE).length === 4);
const lines: VoucherLine[] = [
  { ledger: 'Client One', debit: 0.1, credit: 0, party: true },
  { ledger: 'Freight and Logistics Income', debit: 0.2, credit: 0 },
  { ledger: 'Output GST', debit: 0, credit: 0.3, head: 'GST' },
];
const voucher: Voucher = { kind: 'sales', number: 'INV-1', date: now, party: 'Client One', reference: 'INV-1', narration: 'Client invoice.', lines, sourceId: 'ci1' };
ok('debits and credits sum their own side, rounded to paise', debits(voucher) === 0.3 && credits(voucher) === 0.3);
ok('an empty voucher debits and credits nothing', debits({ ...voucher, lines: [] }) === 0 && credits({ ...voucher, lines: [] }) === 0);
ok('a document counts from its approval, and from its drafting until then', docDate({ draftedAt: 100, decidedAt: 200 }) === 200 && docDate({ draftedAt: 100 }) === 100 && docDate({ draftedAt: 100, decidedAt: 0 }) === 0);
ok(
  'an invoice belongs to the entity on its frozen tax, and to home without one',
  invoiceEntity({}) === 'home' && invoiceEntity({ tax: undefined }) === 'home' && invoiceEntity({ tax: { entityId: 'de1' } } as Parameters<typeof invoiceEntity>[0]) === 'de1',
);

done();
