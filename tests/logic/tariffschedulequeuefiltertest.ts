// Customs tariff schedules imported queue filter (#2074): needs attention is a sample
// schedule or one with parts still missing, in use / parts missing / older partition the
// list in the same meanings each row states, and a sample schedule can also be in use.
import { filterSchedules } from '../../src/kernel/tariff';
import { ok, done } from './_ok';

const row = (id: string, sample: boolean, partsIn: number, parts: number) => ({ id, sample, partsIn, parts });
const list = [
  row('current-sample', true, 2, 2),
  row('partial', false, 1, 3),
  row('sample-partial', true, 1, 2),
  row('older', false, 1, 1),
  row('older-sample', true, 1, 1),
];
const ids = (q: Parameters<typeof filterSchedules>[1], current: string | null = 'current-sample') => filterSchedules(list, q, current).map((x) => x.id).join();

ok('all shows every schedule in order', ids('all') === 'current-sample,partial,sample-partial,older,older-sample');
ok('needs attention is sample or parts missing, including the sample in use', ids('attention') === 'current-sample,partial,sample-partial,older-sample');
ok('in use picks out only the current schedule', ids('in-use') === 'current-sample');
ok('sample picks out every sample schedule', ids('sample') === 'current-sample,sample-partial,older-sample');
ok('parts missing and older split the rest as their rows state', ids('parts-missing') === 'partial,sample-partial' && ids('older') === 'older,older-sample');
ok('in use, parts missing and older partition the list', filterSchedules(list, 'in-use', 'current-sample').length + filterSchedules(list, 'parts-missing', 'current-sample').length + filterSchedules(list, 'older', 'current-sample').length === list.length);
ok('with nothing in use, complete schedules are older and none is in use', ids('in-use', null) === '' && ids('older', null) === 'current-sample,older,older-sample');
ok('no schedules filters to nothing', filterSchedules([], 'attention', null).length === 0);
done();
