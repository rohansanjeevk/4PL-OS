// Handling instructions scope filter (#1920): one scope kind each, in the same scope
// meanings each row already states, and all keeps the order.
import { filterInstructions, type Instruction, type InstructionQueue } from '../../src/kernel/instructions';
import { ok, done } from './_ok';

const row = (key: string, scope: Instruction['scope']) => ({ key, scope });
const list = [row('a', 'client'), row('b', 'site'), row('c', 'lane'), row('d', 'item'), row('e', 'client')];
const keys = (q: InstructionQueue) => filterInstructions(list, q).map((x) => x.key).join();

ok('all shows every instruction in order', keys('all') === 'a,b,c,d,e');
ok('client is only client scope', keys('client') === 'a,e');
ok('site is only site scope', keys('site') === 'b');
ok('lane is only lane scope', keys('lane') === 'c');
ok('item is only item scope', keys('item') === 'd');
ok('the scopes partition the instructions', (['client', 'site', 'lane', 'item'] as const).reduce((n, q) => n + filterInstructions(list, q).length, 0) === list.length);
ok('no instructions filters to nothing', filterInstructions([], 'client').length === 0);
done();
