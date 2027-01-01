// Brand returns status filter (#1840): each queue shows only its own returns; lost and damaged share one.
import { ok, done } from './_ok';
import { filterBrandReturns, type BrandReturnState } from '../../src/kernel/brandreturns';

const ret = (id: string, status: BrandReturnState['status']): BrandReturnState =>
  ({ id, status }) as BrandReturnState;
const all = [ret('1', 'requested'), ret('2', 'pickup booked'), ret('3', 'checked in'), ret('4', 'lost'), ret('5', 'damaged'), ret('6', 'requested')];

ok('all shows everything', filterBrandReturns(all, 'all').length === 6);
ok('waiting pickup is requested only', filterBrandReturns(all, 'waiting pickup').map((r) => r.id).join() === '1,6');
ok('pickup booked only', filterBrandReturns(all, 'pickup booked').map((r) => r.id).join() === '2');
ok('checked in only', filterBrandReturns(all, 'checked in').map((r) => r.id).join() === '3');
ok('lost or damaged together', filterBrandReturns(all, 'lost or damaged').map((r) => r.id).join() === '4,5');
ok('empty stays empty', filterBrandReturns([], 'checked in').length === 0);
done();
