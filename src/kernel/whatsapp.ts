// WhatsApp Business practice envelope -> the ordinary intake review, no webhook or live integration.
// Shapes model the documented webhook envelope; all samples and identifiers below are invented.
import { candidatesOf, readDocument } from './docread';
import type { Candidate, StagingItem } from './intake';
import type { Workspace } from './work';

export type PracticeWhatsappPayload = { simulated: true; payload: unknown };
export type PracticeWhatsappDraft = Omit<StagingItem, 'id' | 'createdAt' | 'createdBy' | 'status'>;
export interface PracticeWhatsappResult { drafts: PracticeWhatsappDraft[]; skipped: { id: string; reason: string }[]; error?: string }
const object = (x: unknown): Record<string, unknown> | null => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : null;
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const sandbox = (ws: Workspace) => { if (ws !== 'sandbox') throw new Error('WhatsApp practice is available only in the sandbox.'); };
/** Example only; no real phone numbers, provider connection or credentials. */
export function practiceWhatsappSample(ws: Workspace): PracticeWhatsappPayload {
  sandbox(ws);
  return { simulated: true, payload: { object: 'whatsapp_business_account', entry: [{ id: 'sample-business', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', messages: [{ id: 'sample-message-1', type: 'text', text: { body: 'LR: SAMPLE-LR-01\nDelivered at Mumbai on 19/12/2026 10:00.' } }, { id: 'sample-image-1', type: 'image', image: { id: 'sample-media' } }] } }] }] } };
}
/** Parse text messages only. Status receipts and unsupported media never become a guessed milestone. */
export function parsePracticeWhatsapp(ws: Workspace, input: PracticeWhatsappPayload): { messages: { id: string; text: string }[]; skipped: { id: string; reason: string }[]; error?: string } {
  sandbox(ws);
  const out: { messages: { id: string; text: string }[]; skipped: { id: string; reason: string }[]; error?: string } = { messages: [], skipped: [] };
  const root = object(input?.payload);
  if (input?.simulated !== true || root?.object !== 'whatsapp_business_account' || !Array.isArray(root.entry)) return { ...out, error: 'Expected a simulated WhatsApp Business envelope.' };
  if (root.entry.length > 100 || root.entry.some(e => arr(object(e)?.changes).length > 100)) return { ...out, error: 'Sample envelope is too large.' };
  const seen = new Set<string>(); let count = 0;
  for (const entry of arr(root.entry)) for (const change of arr(object(entry)?.changes)) {
    const c = object(change), value = object(c?.value);
    if (c?.field !== 'messages' || value?.messaging_product !== 'whatsapp') continue;
    for (const raw of arr(value.messages)) {
      if (++count > 100) return { messages: [], skipped: [], error: 'At most 100 sample messages are allowed.' };
      const m = object(raw), id = typeof m?.id === 'string' ? m.id.trim() : '';
      if (!id || id.length > 160) { out.skipped.push({ id: '', reason: 'Message has no usable ID.' }); continue; }
      if (seen.has(id)) { out.skipped.push({ id, reason: 'Duplicate message in this envelope.' }); continue; }
      seen.add(id);
      const body = object(m?.text)?.body;
      if (m?.type !== 'text' || typeof body !== 'string') { out.skipped.push({ id, reason: 'Only text is supported; media and other messages need a later provider integration.' }); continue; }
      if (!body.trim() || body.length > 10000) { out.skipped.push({ id, reason: 'Text is empty or too long.' }); continue; }
      out.messages.push({ id, text: body });
    }
  }
  return out;
}
/** Rule reader first; optional Claude suggestion is still unchecked and always enters the ordinary inbox. */
export async function preparePracticeWhatsapp(ws: Workspace, payload: PracticeWhatsappPayload, useAi = false): Promise<PracticeWhatsappResult> {
  const parsed = parsePracticeWhatsapp(ws, payload);
  if (parsed.error) return { drafts: [], skipped: parsed.skipped, error: parsed.error };
  const drafts: PracticeWhatsappDraft[] = [];
  for (const message of parsed.messages) {
    const read = readDocument(message.text), rules = candidatesOf(read);
    let candidates: Candidate[] = rules, method = 'Rules', injectionDetected = false;
    if (useAi) {
      try {
        const { extractText } = await import('./aitasks');
        const ai = await extractText('email', message.text);
        if (!ai.injectionDetected && !read.statusBlocked && ai.candidates.length) { candidates = ai.candidates; method = 'AI suggestion'; }
        injectionDetected ||= ai.injectionDetected;
      } catch { method = 'Rules (AI unavailable)'; }
    }
    // Every row is deselected. Only a person in the inbox can select, resolve and post it.
    drafts.push({ source: 'sim', label: `Practice WhatsApp · ${message.id}`.slice(0, 120), candidates: candidates.map(c => ({ ...c, pod: undefined, include: false })), raw: { snippet: message.text.slice(0, 280), summary: `${method}; simulated text. Review before selecting any event.` }, extracted: { injectionDetected, simulated: true } });
  }
  return { drafts, skipped: parsed.skipped };
}
