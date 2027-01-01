// Fields read queue filter (#2052): needs attention is a field the reader is unsure of (below SURE, as the
// row marks it) or one Claude's check disagrees with; sure is neither, so the two partition the fields.
import { ok, done } from './_ok';
import { filterReadFields, SURE, type ReadField, type ReadFieldQueue } from '../../src/kernel/docread';

const field = (key: ReadField['key'], confidence: number, verdict?: 'agree' | 'disagree' | 'unsure'): ReadField => ({
  key,
  value: 'x',
  confidence,
  evidence: 'line',
  ...(verdict ? { check: { verdict } } : {}),
});
const fields = [
  field('blNumber', 0.9),
  field('container', SURE),
  field('vessel', SURE - 0.01),
  field('pol', 0.95, 'disagree'),
  field('pod', 0.4, 'disagree'),
  field('shipper', 0.9, 'agree'),
  field('consignee', 0.9, 'unsure'),
];
const keys = (q: ReadFieldQueue) => filterReadFields(fields, q).map((f) => f.key);

ok('all keeps every field in order', keys('all').join() === 'blNumber,container,vessel,pol,pod,shipper,consignee');
ok('unsure is below SURE only; exactly SURE is sure', keys('unsure').join() === 'vessel,pod');
ok('Claude disagrees is the disagree verdict only', keys('disagree').join() === 'pol,pod');
ok('needs attention is unsure or disagreed with', keys('attention').join() === 'vessel,pol,pod');
ok('sure is neither unsure nor disagreed with', keys('sure').join() === 'blNumber,container,shipper,consignee');
ok('needs attention and sure partition the fields', keys('attention').length + keys('sure').length === fields.length);
ok('an unsure field Claude also disagrees with is in both queues', keys('unsure').includes('pod') && keys('disagree').includes('pod'));
ok('an empty list stays empty in every queue', (['attention', 'unsure', 'disagree', 'sure', 'all'] as const).every((q) => filterReadFields([], q).length === 0));
done();
