// The paid test of the reading step (#1544), tried with stand-ins before a real call is made: it can never spend more than
// was agreed, a broken call counts at its most, and it is judged by the rule set down before it. No model is called here, and
// the 12 new clients are not touched: only clients the crew has long been mended on.
import { readFileSync } from 'node:fs';
import { costOf, MODEL } from '../../server/ai/handler';
import { CLAUDE_READS_SETUP, MOST_OUT } from '../../src/kernel/setupreader';
import { billPacks4 } from '../synth/billclients4';
import { BUDGET, NotStarted, purse, report, runLive, TurnedAway, verdict, type Api, type LivePack, type Reply, type Row } from '../synth/setuplive';
import { done, ok } from './_ok';

const j = (x: unknown) => JSON.stringify(x);
const now = () => Promise.resolve();
const says = (r: Partial<Reply> = {}): Api => ({ count: async () => 5000, send: async () => ({ text: '{"answers": []}', input: 5000, output: 1000, stop: 'end_turn', ...r }) });
const tries = async (f: () => Promise<unknown>) => f().then(() => '', (e: Error) => e.message);

ok('the budget is what was agreed', BUDGET === 6_600_000);
ok('a run can ask for less and never for more', purse(says(), MODEL, 50_000_000).most === BUDGET && purse(says(), MODEL, 1_000_000).most === 1_000_000);

// every call as dear as it can be: it stops by itself, under the budget
const dear = purse(says({ output: MOST_OUT }), MODEL, BUDGET);
let stop = '';
for (let n = 0; n < 200 && !stop; n++) stop = await tries(() => dear.ask('a')('x'));
ok('at the dearest it stops before the budget is passed', /^Stopped/.test(stop) && dear.spent() <= BUDGET && dear.spent() > BUDGET * 0.9, j({ stop, spent: dear.spent() }));
ok('what a call cost is counted at the list price', dear.calls[0].cost === costOf(MODEL, 5000, MOST_OUT));

// calls that break off, or are turned away
const broken = purse({ ...says(), send: async () => { throw new Error('socket closed'); } }, MODEL, BUDGET, undefined, now);
ok('a call that breaks off is counted at the most it could cost', (await tries(() => broken.ask('a')('x'))) === 'socket closed' && broken.spent() >= costOf(MODEL, 5000, MOST_OUT), j(broken.calls));
let sent = 0;
const busy = purse({ ...says(), send: async () => { sent++; throw new NotStarted('overloaded'); } }, MODEL, BUDGET, undefined, now);
ok('a call that never started costs nothing, and is tried four times at most', (await tries(() => busy.ask('a')('x'))) === 'overloaded' && busy.spent() === 0 && sent === 4);
const cut = purse(says({ stop: 'max_tokens', output: MOST_OUT }), MODEL, BUDGET);
ok('an answer cut off at its limit is paid for once and not used', /cut off/.test(await tries(() => cut.ask('a')('x'))) && cut.calls.length === 1);
const talk = purse(says({ text: 'I would rather not.' }), MODEL, BUDGET);
ok('an answer that is not in form is paid for once and not used', (await tries(() => talk.ask('a')('x'))) !== '' && talk.calls.length === 1 && talk.spent() === costOf(MODEL, 5000, 1000));

// the run and its score, on clients that are known
const packs = billPacks4().slice(0, 2) as unknown as LivePack[];
const quiet = purse(says(), MODEL, BUDGET);
const rows = await runLive(packs, quiet);
ok('a reader that settles nothing leaves the rules’ own score', rows.length === 2 && rows.every((r) => r.read && j(r.bills.rules) === j(r.bills.both) && j(r.values.rules) === j(r.values.both)), j(rows));
const poor = await runLive(packs, purse(says(), MODEL, 100_000));
ok('when the money is gone the rest is marked as not read, and there is no result', poor.every((r) => !r.read) && /^Not finished/.test(verdict(poor)));

const shut = purse({ ...says(), send: async () => { sent++; throw new TurnedAway('credit balance is too low'); } }, MODEL, BUDGET, undefined, now);
sent = 0;
ok('a key that is turned away ends the run at once, with nothing spent', (await tries(() => runLive(packs, shut))) === 'credit balance is too low' && sent === 1 && shut.spent() === 0);

// the rule, set before the test
const row = (right: number, x: Partial<Row> = {}): Row => ({ ...rows[0], bills: { rules: { right: 0, wrong: 0, asked: 8, missed: 0 }, both: { right, wrong: 0, asked: 8 - right, missed: 0 } }, taken: 20, ...x });
const twelve = (right: number) => Array.from({ length: 12 }, () => row(right));
ok('more bills right on every client passes', /^It passed/.test(verdict(twelve(3))));
ok('one wrong bill keeps it off, however many are right', /^It stays off: 1 order billed wrong/.test(verdict([...twelve(5).slice(1), row(5, { bills: { rules: rows[0].bills.rules, both: { right: 5, wrong: 1, asked: 2, missed: 0 } } })])));
ok('more than 1 in 100 wrong values keeps it off', /more than 1 in 100/.test(verdict(twelve(3).map((r, n) => (n < 3 ? { ...r, values: { rules: { ...r.values.rules, wrong: 0 }, both: { ...r.values.rules, wrong: 1 } } } : r)))));
ok('a gain on one client alone could be chance', /could be chance/.test(verdict([row(6), ...twelve(0).slice(1)])));
ok('wrong bills stand first in the report', report(rows, quiet, MODEL).indexOf('billed wrong') < report(rows, quiet, MODEL).indexOf('billed right'));

// where the key can go
const flow = readFileSync('.github/workflows/setup-reader-test.yml', 'utf8');
ok('it runs by hand only, and one step alone gets the key', /on:\n {2}workflow_dispatch:\n\n/.test(flow) && flow.split('secrets.').length === 2 && !/pull_request|schedule|push:/.test(flow));
ok('the switch is still off', CLAUDE_READS_SETUP === false);
done();
