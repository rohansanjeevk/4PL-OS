// The simulated Tally XML practice interchange (#1031): both directions refuse live use, reading
// refuses DTDs and oversized files before any parsing, and writing escapes text, labels itself
// simulated and refuses records Tally would not accept. The parse round trip needs a browser
// DOMParser, so that stays with tests/browser/tally.spec.ts.
import { ok, done } from './_ok';
import { readTallyXml, writeTallyXml, type TallyBook } from '../../src/kernel/tally';

const book: TallyBook = {
  ledgers: [{ name: 'A & B <Co> "x"', parent: 'Sundry Debtors' }],
  vouchers: [{
    date: '20261222', type: 'Sales', number: 'INV-1', party: "O'Brien & Sons", narration: 'Goods <delivered>',
    lines: [
      { ledger: 'Sales', amount: '-100.50' },
      { ledger: "O'Brien & Sons", amount: '100.50' },
    ],
  }],
};
const throws = (fn: () => unknown, part: string) => {
  try { fn(); return false; } catch (e) { return String(e).includes(part); }
};

// live use is refused in both directions: practice files are sandbox only
ok('reading refuses live use', readTallyXml('<ENVELOPE/>', true).error === 'Tally practice files are available only in the sandbox.');
ok('writing refuses live use', throws(() => writeTallyXml(book, true), 'available only in the sandbox'));

// reading refuses dangerous or oversized files before parsing anything
ok('reading refuses a DTD', (readTallyXml('<!DOCTYPE x><ENVELOPE/>', false).error ?? '').includes('DTD'));
ok('reading refuses an entity declaration', (readTallyXml('<!entity x "y"><ENVELOPE/>', false).error ?? '').includes('entity'));
ok('reading refuses an oversized file', (readTallyXml('x'.repeat(2_000_001), false).error ?? '').includes('too large'));
ok('a refused read returns an empty book and no refusals',
  readTallyXml('<!DOCTYPE x><ENVELOPE/>', false).book.ledgers.length === 0 &&
  readTallyXml('<!DOCTYPE x><ENVELOPE/>', false).refused.length === 0);
// in this node test environment there is no DOMParser, so even a clean envelope cannot be read here
ok('reading without an XML parser says so', readTallyXml('<ENVELOPE/>', false).error === 'XML parser unavailable.');

// writing: envelopes, simulated label, escaping, sign convention
const files = writeTallyXml(book, false);
ok('both files warn that the data is simulated',
  files.ledgers.includes('SIMULATED practice data: do not import into real books') &&
  files.vouchers.includes('SIMULATED practice data: do not import into real books'));
ok('ledgers go in an All Masters envelope, vouchers in a Vouchers envelope',
  files.ledgers.includes('<REPORTNAME>All Masters</REPORTNAME>') &&
  files.vouchers.includes('<REPORTNAME>Vouchers</REPORTNAME>'));
ok('ledger names are escaped in the attribute and the element',
  files.ledgers.includes('NAME="A &amp; B &lt;Co&gt; &quot;x&quot;"') &&
  files.ledgers.includes('<NAME>A &amp; B &lt;Co&gt; &quot;x&quot;</NAME>'));
ok('party, narration and line ledgers are escaped',
  files.vouchers.includes('<PARTYLEDGERNAME>O&apos;Brien &amp; Sons</PARTYLEDGERNAME>') &&
  files.vouchers.includes('<NARRATION>Goods &lt;delivered&gt;</NARRATION>') &&
  files.vouchers.includes('<LEDGERNAME>O&apos;Brien &amp; Sons</LEDGERNAME>'));
ok('a negative amount is deemed positive, a positive one is not',
  files.vouchers.includes('<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-100.50</AMOUNT>') &&
  files.vouchers.includes('<ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>100.50</AMOUNT>'));
ok('an empty book still writes both envelopes',
  writeTallyXml({ ledgers: [], vouchers: [] }, false).ledgers.includes('<REQUESTDATA></REQUESTDATA>'));

// writing refuses records that are not plain, valid practice data
const voucher = book.vouchers[0];
ok('writing refuses a ledger without a name or parent',
  throws(() => writeTallyXml({ ledgers: [{ name: '  ', parent: 'X' }], vouchers: [] }, false), 'Invalid ledger') &&
  throws(() => writeTallyXml({ ledgers: [{ name: 'X', parent: '' }], vouchers: [] }, false), 'Invalid ledger'));
ok('writing refuses an impossible or malformed voucher date',
  throws(() => writeTallyXml({ ledgers: [], vouchers: [{ ...voucher, date: '20260230' }] }, false), 'Invalid voucher') &&
  throws(() => writeTallyXml({ ledgers: [], vouchers: [{ ...voucher, date: '2026-12-22' }] }, false), 'Invalid voucher'));
ok('writing refuses amounts that are not plain decimal rupees',
  ['1,000', '100.555', '01', '1e3', ''].every((amount) =>
    throws(() => writeTallyXml({ ledgers: [], vouchers: [{ ...voucher, lines: [{ ledger: 'Sales', amount }] }] }, false), 'Invalid voucher')));
ok('writing refuses a voucher with no lines or no number',
  throws(() => writeTallyXml({ ledgers: [], vouchers: [{ ...voucher, lines: [] }] }, false), 'Invalid voucher') &&
  throws(() => writeTallyXml({ ledgers: [], vouchers: [{ ...voucher, number: '' }] }, false), 'Invalid voucher'));

done();
