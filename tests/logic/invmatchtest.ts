// Matched first time (#287): the Audit tile reads the share from kernel/metrics.ts, with its count and range.
import { ok, done } from './_ok';
import { invoicesMatched, wilson, OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { InvoiceState, LineStatus } from '../../src/kernel/audit';

const inv = (id: string, ...st: LineStatus[]) => ({ id, matches: st.map((status, n) => ({ n, status })) }) as unknown as InvoiceState;

const none = invoicesMatched([]);
ok('no invoices: no share and no range', none.n === 0 && none.k === 0 && none.value === null && Number.isNaN(none.lo), JSON.stringify(none));

const set = [
  inv('a', 'ok', 'ok'),
  inv('b', 'ok', 'pass'), // tax passed through
  inv('c', 'under'),
  inv('d', 'ok', 'accepted'), // a person accepted a line: not first time
  inv('e', 'duplicate'),
  inv('f', 'ok', 'over'),
  inv('g', 'no-evidence'),
  inv('h'), // not matched yet
];
const r = invoicesMatched(set);
ok('ok, tax passed through and under count as matched', r.k === 3, `k=${r.k}`);
ok('every invoice received is in the denominator', r.n === 8, `n=${r.n}`);
ok('share is k over n', r.value === 3 / 8);
const [lo, hi] = wilson(3, 8);
ok('range is the Wilson interval', r.lo === lo && r.hi === hi && r.lo < r.value! && r.hi > r.value!);
ok('accepted line is not first time', invoicesMatched([inv('d', 'ok', 'accepted')]).k === 0);
ok('duplicate is not matched', invoicesMatched([inv('e', 'duplicate')]).k === 0);
ok('invoice with no lines matched yet is not matched', invoicesMatched([inv('h')]).k === 0);
ok('defined once in the catalogue', /Wilson/.test(OTHER_DEFINITIONS.invoicesMatched?.definition ?? ''));
done();
