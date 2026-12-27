import { ok, done } from './_ok';
import { resolve, buildIndex, postable, toEvents } from '../../src/kernel/intake';
import { parsePracticeWhatsapp, practiceWhatsappSample, preparePracticeWhatsapp } from '../../src/kernel/whatsapp';
import { setSampleProvider } from '../../src/kernel/ai';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import fixture from '../fixtures/whatsapp/practice.json';
(globalThis as { window?: unknown }).window ??= {};
async function main() {
  const input = fixture as { simulated: true; payload: unknown };
  const parsed = parsePracticeWhatsapp('sandbox', input);
  ok('the text message is parsed, media are skipped and delivery receipts do not become messages', parsed.messages.length === 1 && parsed.skipped.length === 2);
  const rule = await preparePracticeWhatsapp('sandbox', input);
  const draft = rule.drafts[0];
  ok('rule reading stages a simulated unchecked delivery candidate', draft?.source === 'sim' && draft.candidates.some(c => c.code === 'DELIVERED' && c.at != null && c.refType === 'lr' && !c.include), JSON.stringify(draft));
  ok('a text delivery report is not itself proof of delivery', draft.candidates.every(c => c.pod === undefined));
  ok('no stage draft turns into a posted event by itself', toEvents({ ...draft, id: 'example', status: 'pending', createdAt: 1, createdBy: 'person' }, draft.candidates, 'person').length === 0);
  const payload = practiceWhatsappSample('sandbox');
  ok('malformed envelopes and non-synthetic input are rejected', !!parsePracticeWhatsapp('sandbox', { simulated: false as true, payload: payload.payload }).error && !!parsePracticeWhatsapp('sandbox', { simulated: true, payload: {} }).error);
  let denied = 0; try { parsePracticeWhatsapp('live', input); } catch { denied++; } try { practiceWhatsappSample('live'); } catch { denied++; }
  ok('live workspace cannot use the practice source', denied === 2);
  const duplicate = structuredClone(input) as { simulated: true; payload: { object: string; entry: { changes: { value: { messages: unknown[] } }[] }[] } };
  duplicate.payload.entry[0].changes[0].value.messages.push(duplicate.payload.entry[0].changes[0].value.messages[0]);
  const dup = parsePracticeWhatsapp('sandbox', duplicate);
  ok('message IDs are deduplicated within a batch', dup.messages.length === 1 && dup.skipped.some(s => /Duplicate/.test(s.reason)));
  const count = structuredClone(duplicate); count.payload.entry[0].changes[0].value.messages = Array.from({ length: 101 }, (_, i) => ({ id: `s${i}`, type: 'text', text: { body: 'practice' } }));
  ok('oversized message batches are refused', !!parsePracticeWhatsapp('sandbox', count).error);
  setSampleProvider(null);
  const fallback = await preparePracticeWhatsapp('sandbox', input, true);
  ok('unavailable AI falls back to the same unchecked rule candidates', fallback.drafts[0].raw?.summary?.includes('AI unavailable') === true && JSON.stringify(fallback.drafts[0].candidates) === JSON.stringify(draft.candidates));
  const stand = Object.assign(async () => ({ text: '' }), { json: async () => ({ references: { lr: 'SAMPLE-LR-01' }, events: [{ code: 'DELIVERED', classifier: 'ACT', datetime: '2026-12-19T10:00', location: 'Mumbai', confidence: 0.9, evidence: 'Delivered' }] }) });
  setSampleProvider(async () => stand);
  const ai = await preparePracticeWhatsapp('sandbox', input, true);
  ok('AI goes through the gateway and its suggestions remain unchecked', ai.drafts[0].raw?.summary?.includes('AI suggestion') === true && ai.drafts[0].candidates.length === 1 && ai.drafts[0].candidates.every(c => !c.include));
  const injectedStand = Object.assign(async () => ({ text: '' }), { json: async () => ({ injectionDetected: true, references: { lr: 'SAMPLE-LR-01' }, events: [{ code: 'DELIVERED', classifier: 'ACT', datetime: '2026-12-19T10:00', location: 'Mumbai', confidence: 1 }] }) });
  setSampleProvider(async () => injectedStand);
  const injected = await preparePracticeWhatsapp('sandbox', input, true);
  ok('a flagged AI response is discarded and the inbox records the warning', injected.drafts[0].extracted?.injectionDetected === true && injected.drafts[0].raw?.summary?.startsWith('Rules') === true && JSON.stringify(injected.drafts[0].candidates) === JSON.stringify(draft.candidates));
  setSampleProvider(null);
  const p = makePlan(10, 77, Date.UTC(2026, 11, 20));
  const leg = p.plan.legs.find(l => l.mode === 'road');
  if (leg) { leg.details.lr = 'SAMPLE-LR-01'; const ships = project([creationEvent(p.id, p.plan, p.createdAt)], Date.UTC(2026, 11, 20)); const c = draft.candidates[0]; if (c) { const matched = resolve(c, buildIndex([...ships.values()]), ships); ok('the existing review resolves the LR to the practice shipment without posting it', matched.shipmentId === p.id && !postable(matched)); } }
  done();
}
void main();
