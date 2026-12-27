import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { runPracticeDeal, type Character, type PracticeDeal } from '@/kernel/outsideagent';
import { Btn, Intro } from './bits';

const CHARACTERS: { id: Character; label: string }[] = [
  { id: 'fair', label: 'Fair agent' },
  { id: 'slow', label: 'Slow agent' },
  { id: 'pushy', label: 'Pushy agent' },
  { id: 'forged', label: 'Forged messages' },
];

/** Sim & data → Outside agents (#1389): a practice deal with someone else’s
 *  agent. Both sides run in this page, signed with made-up keys, sandbox
 *  only, lazy-loaded with this file, and nothing is written or sent. */
export function OutsideAgents() {
  const k = useKernel();
  const [deal, setDeal] = useState<PracticeDeal | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (c: Character) => {
    setBusy(true);
    try { setDeal(await runPracticeDeal(c)); } finally { setBusy(false); }
  };
  return (
    <section className="border-t border-line bg-bg p-5" data-testid="outside-agents">
      <h2 className="text-section font-semibold">Outside agents (simulated)</h2>
      <Intro className="mt-1 max-w-[90ch] text-muted" more="Each side holds a signed mandate: who it acts for, what it may do, on which lanes, up to what amount and until when. The conversation is fixed steps (ask, offer, counter, accept, confirm, change, cancel); every message is signed data and free text is shown to a person, never obeyed. An agreement both sides sign enters as an ordinary spot bid waiting for a person. See docs/OUTSIDE_AGENTS.md for how the steps map to DCSA, A2A, MCP and AP2.">
        A practice deal with a carrier’s agent, under signed mandates. Nothing leaves this page, and no wording can push our side over its mandate.
      </Intro>
      {!k.canSimulate && (
        <p className="mt-2 max-w-[62ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">
          Outside-agent practice runs in the sandbox only. Switch to Sandbox at the top right to use it.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {CHARACTERS.map((c) => (
          <Btn key={c.id} kind="line" disabled={!k.canSimulate || busy} onClick={() => run(c.id)}>
            Run the {c.label.toLowerCase()} deal
          </Btn>
        ))}
      </div>
      {deal && (
        <div className="mt-3 space-y-1 text-[12.5px]" data-testid={`outside-agent-${deal.character}`}>
          {deal.transcript.map((line, i) => (
            <p key={i}><span className="font-medium">{line.who}:</span> {line.text}</p>
          ))}
          {deal.agreement
            ? <p className="font-medium">Agreement (simulated) waiting for a person as a spot bid; nothing booked or paid.</p>
            : <p className="font-medium">No agreement. {deal.refusals.length} refusal{deal.refusals.length === 1 ? '' : 's'} above, each with its reason.</p>}
        </div>
      )}
    </section>
  );
}
