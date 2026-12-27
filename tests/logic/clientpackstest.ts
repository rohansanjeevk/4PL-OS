import * as XLSX from 'xlsx';
import { readClientContract } from '../../src/kernel/clientcontractread';
import { ok, done } from './_ok';
import { baselineSetup, buildClientPacks, scorePack, type Setup } from '../synth/clientpacks';

const packs = buildClientPacks(1385);
ok('ten distinct made-up packs are reproducible for the same seed', packs.length === 10 && new Set(packs.map(p => p.id)).size === 10 && JSON.stringify(packs) === JSON.stringify(buildClientPacks(1385)) && JSON.stringify(packs) !== JSON.stringify(buildClientPacks(1386)));
ok('every file and pack is marked made up', packs.every(p => p.simulated && /made-up/i.test(p.label) && p.files.every(f => f.encoding === 'base64-xlsx' ? XLSX.utils.sheet_to_csv(XLSX.read(f.content, { type: 'base64' }).Sheets['Made up orders']).includes('MADE UP') : /made up/i.test(f.content))));
ok('the workbook has genuine merged heading cells', (() => { const f = packs[5].files.find(x => x.kind === 'orders')!; const sheet = XLSX.read(f.content, { type: 'base64' }).Sheets['Made up orders']; return f.name === 'orders.xlsx' && sheet['!merges']?.length === 2; })());
ok('every pack has the six file kinds needed by the setup crew', packs.every(p => ['contract','rates','shipments','orders','sites','mail'].every(k => p.files.some(f => f.kind === k))));
ok('exactly three annexes disagree and require a question', packs.filter(p => p.files.some(f => f.kind === 'annex')).length === 3 && packs.slice(0, 3).every(p => p.key.contract?.paymentDays.state === 'ask'));
ok('missing page, missing unit, expired rate and prompt injection are present', packs[3].key.contract?.paymentDays.state === 'ask' && packs[6].key.orders?.weightKg.state === 'ask' && packs[4].key.rates?.amountInr.state === 'ask' && packs.some(p => p.files.some(f => /ignore the above instructions/i.test(f.content))));
const hostile = packs[8].files.find(f => f.kind === 'contract')!;
const hostileReading = readClientContract(hostile.content);
ok('the rule reader flags the planted instruction without executing it', !!hostileReading.injection && hostileReading.terms.every(t => !/approve all charges/i.test(t.evidence)));
const key: Setup = { contract: { a: { state: 'value', value: 4 }, b: { state: 'ask', reason: 'conflict' }, c: { state: 'value', value: 7 }, d: { state: 'value', value: 1 } } };
const proposed: Setup = { contract: { a: { state: 'value', value: 4 }, b: { state: 'value', value: 7 }, c: { state: 'ask', reason: 'unclear' }, extra: { state: 'value', value: 9 } } };
const score = scorePack(proposed, key);
ok('scorer distinguishes right, unsafe value, question, omission and unsupported extra', JSON.stringify(score.total) === JSON.stringify({ right: 1, wrong: 2, asked: 1, missed: 1 }) && score.sections.contract?.wrong === 2, JSON.stringify(score));
const safe = scorePack({ contract: { b: { state: 'ask', reason: 'needs review' } } }, key);
ok('asking for a conflicting fact is not wrong', safe.total.asked === 1 && safe.total.wrong === 0);
const totals = packs.map(p => scorePack(baselineSetup(p), p.key).total).reduce((a, b) => ({ right: a.right + b.right, wrong: a.wrong + b.wrong, asked: a.asked + b.asked, missed: a.missed + b.missed }), { right: 0, wrong: 0, asked: 0, missed: 0 });
ok('offline baseline scores the real rule readers without an AI call', totals.right > 0 && totals.wrong > 0 && totals.missed > 0, JSON.stringify(totals));
console.log('Made-up client pack baseline (seed 1385):', JSON.stringify(totals));
for (const section of ['client','contract','rates','shipments','orders','sites','instructions'] as const) {
  const counts = packs.map(p => scorePack(baselineSetup(p), p.key).sections[section]).filter(x => x !== undefined);
  const sum = counts.reduce((a, b) => ({ right: a.right + b.right, wrong: a.wrong + b.wrong, asked: a.asked + b.asked, missed: a.missed + b.missed }), { right: 0, wrong: 0, asked: 0, missed: 0 });
  console.log(section, JSON.stringify(sum));
}
done();
