import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { practiceWhatsappSample, preparePracticeWhatsapp } from '@/kernel/whatsapp';
import { Btn } from './bits';

/** Only the built-in synthetic example is offered; no provider or webhook is connected. */
export function PracticeWhatsapp({ onStaged }: { onStaged: (id: string) => void }) {
  const k = useKernel(), [ai, setAi] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  if (!k.canSimulate) return null;
  const run = async () => {
    if (!k.canSimulate || !k.canWrite || busy) return;
    setBusy(true); setMessage('');
    try {
      const result = await preparePracticeWhatsapp('sandbox', practiceWhatsappSample('sandbox'), ai);
      if (result.error) { setMessage(result.error); return; }
      let last = '';
      for (const item of result.drafts) last = await k.stage(item);
      if (!last) { setMessage('No text messages to review.'); return; }
      setMessage(`${result.drafts.length} simulated text message(s) staged; ${result.skipped.length} unsupported or duplicate item(s) skipped.`);
      onStaged(last);
    } catch (e) { setMessage(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-3 border-t border-line p-5" aria-label="Practice WhatsApp intake">
      <h2 className="text-section font-semibold">Practice WhatsApp intake</h2>
      <p className="max-w-[90ch] text-muted">Built-in simulated text only. No WhatsApp connection, credentials or webhook. Images and voice notes are not read. Every candidate is unchecked for a person to review.</p>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]" checked={ai} onChange={(e) => setAi(e.target.checked)} />
        Also ask AI to suggest events from the simulated text; rules are used if unavailable
      </label>
      <Btn kind="line" disabled={!k.canWrite || busy} onClick={() => void run()}>Stage practice WhatsApp messages</Btn>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
