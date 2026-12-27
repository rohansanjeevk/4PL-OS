import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { extractImages, factorSummary } from '../../src/kernel/aitasks';
import { candidatesOf, readDocument } from '../../src/kernel/docread';
import { factLines, fitFactors, summarize, type FactorDef, type Outcome } from '../../src/kernel/factors';
import type { Row } from '../../src/kernel/metrics';
import type { ShipmentState } from '../../src/kernel/types';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/vision-factor-goldens.json', 'utf8'));
const photo = new Blob(['synthetic test bytes'], { type: 'image/jpeg' });
const visionGrade = (c: { code?: string; classifier?: string } | undefined) => c?.code === 'DELIVERED' && c.classifier === 'ACT';
const factorGrade = (reply: string, facts: string) => {
  const known = new Set(facts.match(/\d+(?:\.\d+)?/g) ?? []);
  return /simulated/i.test(reply) && /group/i.test(reply) && (reply.match(/\d+(?:\.\d+)?/g) ?? []).every(n => known.has(n));
};
const now = Date.UTC(2026, 11, 22, 12);
const row = (id: string, carrier: string, delayH: number): Row => ({ s: {} as ShipmentState, id, onTime: true, delayH, costInr: null, revenueInr: null, kg: 0, co2Kg: 0, tkm: 0, exceptions: 0, mode: 'road', carrier, deliveredAt: now });
const rows = [1,2,3,4,5,6,7,8,9,10].map((v, i) => row(`a${i}`, 'a', v)).concat([4,6,8,10,12,14,16,18].map((v, i) => row(`b${i}`, 'b', v)));
const group: FactorDef = { id: 'g', name: 'Group', key: r => r.carrier, label: k => k.toUpperCase() };
const delay: Outcome = { id: 'transit', name: 'Delay', value: r => r.delayH, amount: v => `${Math.abs(v)} h`, better: 'low', missing: '' };
const fit = fitFactors(rows, delay, { factors: [group] })!;
const facts = factLines(fit, true).join('\n');
(globalThis as { window?: unknown }).window ??= {};
let jsonReply: unknown = golden.vision.good;
let textReply = golden.factor.good;
let sawImage = false;
let prompt = '';
const stand = Object.assign(async (p: string) => { prompt = p; return { text: textReply }; }, {
  json: async (_p: string, opts: { images?: Blob[] }) => { sawImage = opts.images?.[0] === photo; return jsonReply; },
});
setSampleProvider(async () => stand);
try {
  const vision = await extractImages([photo]);
  ok('image gateway passes the stand-in bytes and retains an actual delivery', sawImage && visionGrade(vision.candidates[0]));
  const fallback = candidatesOf(readDocument(golden.vision.ocrText, { via: 'text', now }));
  ok('the rule reader gives the same event from supplied OCR text', visionGrade(fallback[0]));
  jsonReply = golden.vision.bad;
  ok('an estimated event fails the actual-event grader', !visionGrade((await extractImages([photo])).candidates[0]));
  const good = await factorSummary(facts);
  ok('factor stand-in is graded against the generated simulated facts', prompt.includes(facts) && factorGrade(good, facts));
  textReply = golden.factor.bad;
  ok('an invented factor figure fails the grader', !factorGrade(await factorSummary(facts), facts));
  ok('the rule fallback describes the fitted factor', /group/i.test(summarize(fit)) && /simulated practice data/i.test(facts));
} finally { setSampleProvider(null); }
done();
