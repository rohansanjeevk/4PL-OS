import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { rewordPlaybook, tenderHighlights } from '../../src/kernel/aitasks';
import { checkReword, rewordPrompt, stepLine, type Draft } from '../../src/kernel/knowhow';
import { analyseLane, checkHighlights } from '../../src/kernel/tenderanalysis';
import { DEFAULT_COUNTER, rankLane, type BidState, type Rfq, type RfqLane } from '../../src/kernel/rfq';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/draft-goldens.json', 'utf8'));
const lane: RfqLane = { key: 'road|A|B', mode: 'road', from: 'A', to: 'B', volume: 10, units: 2, basis: 'trip', equipment: 'truck' };
const rfq: Rfq = { id: 'r', title: 'Practice', lanes: [lane], dueAt: 10, maxShare: 0.7, lateCostPerDayInr: 100 };
const bid = (id: string, rate: number): BidState => ({ id, partyId: id, rfqId: 'r', laneKey: lane.key, ccy: 'INR', rate, capacity: 6, validTo: 100, via: 'manual', by: 'buyer', at: 1, revisions: 0 });
const ranking = rankLane(rfq, lane, [bid('Slow', 100), bid('Fast', 104)], id => ({ partyId: id, basis: 'lane', n: 10, pLate: id === 'Slow' ? 0.1 : 0, late: id === 'Slow' ? 1 : 0, lo: 0, hi: 0.4, daysWhenLate: 1 }), new Map());
const fallback = analyseLane(ranking, id => id, DEFAULT_COUNTER, 5);
const draft = { topic: 'SILENT_LEG', steps: golden.playbook.steps.map((text: string) => ({ token: text, text, medianH: null })) } as Draft;
(globalThis as { window?: unknown }).window ??= {};
let reply: unknown = golden.tender.good;
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return reply; } }));
try {
  const good = await tenderHighlights(fallback.facts);
  ok('tender stand-in chooses a verbatim rule-ranked fact', prompt.includes(fallback.facts[0]) && checkHighlights(good, fallback.facts).length === 1);
  reply = golden.tender.bad;
  ok('invented split fails the tender grader and the rule ranking remains', checkHighlights(await tenderHighlights(fallback.facts), fallback.facts).length === 0 && fallback.facts.length > 0);
  reply = golden.playbook.good;
  const worded = await rewordPlaybook(rewordPrompt(draft));
  ok('playbook stand-in passes the step grader', prompt.includes(golden.playbook.steps[0]) && checkReword(draft, worded)?.length === 2);
  reply = golden.playbook.bad;
  ok('new timing fails the grader and leaves the rule wording', checkReword(draft, await rewordPlaybook(rewordPrompt(draft))) === null && draft.steps.map(stepLine).join('|') === golden.playbook.steps.join('|'));
} finally { setSampleProvider(null); }
done();
