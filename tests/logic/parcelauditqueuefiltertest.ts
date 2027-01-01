// Parcel invoice audit queue filter (#2078): needs attention is any line not as the sheet,
// billed above the sheet is over the same tolerance the audit itself uses, and needs
// attention and as-the-sheet partition the lines, in the same meanings each row states.
import { filterParcelAuditLines, PARCEL_TOL_INR, type AuditFlag, type AuditLine } from '../../src/kernel/parcel';
import { ok, done } from './_ok';

const row = (n: number, flag: AuditFlag, over: number): AuditLine => ({ line: { n, billedKg: 1, freight: 0, fuel: 0, cod: 0 }, flag, billed: 0, expected: null, over, evidence: [] });
const list = [
  row(1, 'ok', 0),
  row(2, 'ok', PARCEL_TOL_INR),
  row(3, 'zone', 50),
  row(4, 'weight', 20),
  row(5, 'rate', PARCEL_TOL_INR + 0.01),
  row(6, 'unmatched', 0),
  row(7, 'no-sheet', 0),
];
const ns = (q: Parameters<typeof filterParcelAuditLines>[1]) => filterParcelAuditLines(list, q).map((x) => x.line.n).join();

ok('all shows every line in order', ns('all') === '1,2,3,4,5,6,7');
ok('needs attention is every line not as the sheet', ns('attention') === '3,4,5,6,7');
ok('billed above the sheet is over the audit tolerance, exactly the tolerance is not above', ns('above') === '3,4,5');
ok('no parcel of ours and sheet not on record pick out their own flags', ns('unmatched') === '6' && ns('no-sheet') === '7');
ok('as the sheet picks out only the ok lines', ns('ok') === '1,2');
ok('needs attention and as the sheet partition the lines', filterParcelAuditLines(list, 'attention').length + filterParcelAuditLines(list, 'ok').length === list.length);
ok('no lines filters to nothing', filterParcelAuditLines([], 'attention').length === 0);
done();
