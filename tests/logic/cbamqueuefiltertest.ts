// The CBAM pack rows queue filter (#1968): needs-attention and no-gaps partition the rows, a row with no
// covering answer is never no-gaps, and not-verified counts only rows with an answer, as the pack totals do.
import { ok, done } from './_ok';
import { buildCbamPack, filterPackRows, yearPeriod, type CbamAnswer, type CbamLine } from '../../src/kernel/cbam';

const line = (over: Partial<CbamLine> = {}): CbamLine => ({
  id: 'l1', shipmentRef: 'EXP-1', importer: 'Acme Steel BV', cnCode: '72083900', quantity: 100, unit: 'tonnes',
  originCountry: 'IN', installationId: 'plant-1', installationName: 'Plant One', exportDate: '2026-02-10',
  source: 'Shipping bill 1234', ...over,
});
const answer = (over: Partial<CbamAnswer> = {}): CbamAnswer => ({
  id: 'a1', installationId: 'plant-1', periodFrom: '2026-01-01', periodTo: '2026-12-31',
  directTco2ePerUnit: 1.8, indirectTco2ePerUnit: 0.2, unit: 'tonnes', basis: 'actual',
  method: 'Metered fuel and electricity', source: 'Producer statement 2026-03-15',
  verification: { status: 'verified', verifier: 'Veritas', verifiedOn: '2026-04-01' }, ...over,
});

const pack = buildCbamPack({
  lines: [
    line(),
    line({ id: 'l2', shipmentRef: 'EXP-2', installationId: 'plant-2', installationName: 'Plant Two' }),
    line({ id: 'l3', shipmentRef: 'EXP-3', installationId: 'plant-3', installationName: 'Plant Three' }),
    line({ id: 'l4', shipmentRef: 'EXP-4', installationId: 'plant-4', installationName: 'Plant Four' }),
    line({ id: 'l5', shipmentRef: 'EXP-5', installationId: 'plant-5', installationName: 'Plant Five' }),
  ],
  answers: [
    answer(),
    answer({ id: 'a2', installationId: 'plant-2', verification: { status: 'not-verified' } }),
    answer({ id: 'a3', installationId: 'plant-3', basis: 'default', verification: { status: 'not-verified' } }),
    answer({ id: 'a5', installationId: 'plant-5', indirectTco2ePerUnit: undefined }),
  ],
}, 'Acme Steel BV', yearPeriod(2026), 0);

const refs = (q: Parameters<typeof filterPackRows>[1]) => filterPackRows(pack.rows, q).map((r) => r.line.shipmentRef).join(',');
ok('all rows shows every pack row', refs('all') === 'EXP-1,EXP-2,EXP-3,EXP-4,EXP-5');
ok('no gaps is only the covered rows without gaps', refs('nogaps') === 'EXP-1,EXP-2,EXP-3');
ok('needs attention is the rows with gaps', refs('attention') === 'EXP-4,EXP-5');
ok('needs attention and no gaps partition the rows',
  filterPackRows(pack.rows, 'attention').length + filterPackRows(pack.rows, 'nogaps').length === pack.rows.length);
ok('no covering answer is the unanswered row', refs('noanswer') === 'EXP-4');
ok('a row with no covering answer is never no-gaps', !filterPackRows(pack.rows, 'nogaps').some((r) => !r.answer));
ok('default values is only the default-basis row', refs('default') === 'EXP-3');
ok('not verified counts answered rows only, as the totals do',
  refs('notverified') === 'EXP-2,EXP-3' && filterPackRows(pack.rows, 'notverified').length === pack.totals.notVerifiedLines);
ok('an empty list stays empty in every queue',
  (['attention', 'noanswer', 'default', 'notverified', 'nogaps', 'all'] as const).every((q) => filterPackRows([], q).length === 0));
done();
