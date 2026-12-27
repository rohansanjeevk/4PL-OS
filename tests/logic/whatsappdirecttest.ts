import { ok, done } from './_ok';
import { parsePracticeWhatsapp, practiceWhatsappSample, preparePracticeWhatsapp } from '../../src/kernel/whatsapp';
import type { PracticeWhatsappPayload } from '../../src/kernel/whatsapp';

// Direct coverage of src/kernel/whatsapp.ts: whatsapptest.ts reaches these
// functions only through the intake re-export. Sandbox/simulated data only.
const envelope = (messages: unknown[]): PracticeWhatsappPayload => ({
  simulated: true,
  payload: { object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', messages } }] }] },
});
const text = (id: unknown, body: unknown) => ({ id, type: 'text', text: { body } });

async function main() {
  const ids = parsePracticeWhatsapp('sandbox', envelope([text(undefined, 'hi'), text('  ', 'hi'), text('x'.repeat(161), 'hi'), text('  sample-1  ', 'hi'), text('y'.repeat(160), 'hi')]));
  ok('messages without a usable ID are skipped and IDs are trimmed', ids.messages.length === 2 && ids.messages[0].id === 'sample-1' && ids.skipped.length === 3 && ids.skipped.every(s => /usable ID/.test(s.reason)), JSON.stringify(ids.skipped));
  const bodies = parsePracticeWhatsapp('sandbox', envelope([text('a', '   '), text('b', 'z'.repeat(10001)), text('c', 'z'.repeat(10000)), text('d', 42)]));
  ok('empty, overlong and non-string text is skipped, the length limit itself is kept', bodies.messages.length === 1 && bodies.messages[0].id === 'c' && bodies.skipped.length === 3, JSON.stringify(bodies.skipped));
  const ignored = parsePracticeWhatsapp('sandbox', { simulated: true, payload: { object: 'whatsapp_business_account', entry: [{ changes: [
    { field: 'statuses', value: { messaging_product: 'whatsapp', messages: [text('a', 'hi')] } },
    { field: 'messages', value: { messaging_product: 'sms', messages: [text('b', 'hi')] } },
  ] }] } });
  ok('non-messages changes and other products are ignored, not guessed at', !ignored.error && ignored.messages.length === 0 && ignored.skipped.length === 0);
  const manyEntries = parsePracticeWhatsapp('sandbox', { simulated: true, payload: { object: 'whatsapp_business_account', entry: Array.from({ length: 101 }, () => ({ changes: [] })) } });
  const manyChanges = parsePracticeWhatsapp('sandbox', { simulated: true, payload: { object: 'whatsapp_business_account', entry: [{ changes: Array.from({ length: 101 }, () => ({})) }] } });
  ok('oversized entry and change lists are refused', !!manyEntries.error && !!manyChanges.error);
  let denied = false;
  try { await preparePracticeWhatsapp('live', envelope([text('a', 'hi')])); } catch { denied = true; }
  ok('preparing drafts is refused outside the sandbox', denied);
  const bad = await preparePracticeWhatsapp('sandbox', { simulated: true, payload: {} });
  ok('a malformed envelope prepares no drafts and keeps the error', bad.drafts.length === 0 && !!bad.error);
  const sample = practiceWhatsappSample('sandbox');
  const parsedSample = parsePracticeWhatsapp('sandbox', sample);
  ok('the sample is simulated and its media message is skipped', sample.simulated === true && parsedSample.messages.length === 1 && parsedSample.skipped.length === 1);
  const prepared = await preparePracticeWhatsapp('sandbox', sample);
  const draft = prepared.drafts[0];
  ok('a prepared draft stays simulated, unchecked and without proof of delivery', draft?.source === 'sim' && draft.extracted?.simulated === true && draft.candidates.every(c => !c.include && c.pod === undefined), JSON.stringify(draft));
  done();
}
void main();
