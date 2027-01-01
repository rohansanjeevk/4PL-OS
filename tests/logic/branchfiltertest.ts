// The branches queue filter (#1952): live/sandbox partition the list by the workspace each row
// states, all keeps everything, and order is kept.
import { ok, done } from './_ok';
import { filterBranches, type BranchInfo } from '../../src/kernel/branches';

const branch = (id: string, from: BranchInfo['from']): BranchInfo => ({ id, name: id, maker: 'u1', leftAt: 1, from, colour: '#7c3aed', createdAt: 1 });
const list = [branch('a', 'live'), branch('b', 'sandbox'), branch('c', 'live')];

ok('live keeps only branches made from Live', filterBranches(list, 'live').map((b) => b.id).join(',') === 'a,c');
ok('sandbox keeps only branches made from Sandbox', filterBranches(list, 'sandbox').map((b) => b.id).join(',') === 'b');
ok('all keeps everything in order', filterBranches(list, 'all').map((b) => b.id).join(',') === 'a,b,c');
ok('live and sandbox partition the list', filterBranches(list, 'live').length + filterBranches(list, 'sandbox').length === list.length);
ok('an empty list stays empty in every queue', filterBranches([], 'live').length === 0 && filterBranches([], 'all').length === 0);

done();
