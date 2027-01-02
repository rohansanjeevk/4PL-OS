import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { practiceAgentGate, type PracticeAgentChoices } from '@/kernel/practiceagentgate';

export function PracticeAgentGate() {
  const k = useKernel();
  const [choices, setChoices] = useState<PracticeAgentChoices>({ action: 'post', mode: 'shadow', hasLimit: false, runner: 'page' });
  const reasons = practiceAgentGate(choices, k.now, k.workspace, k.canSimulate);
  if (!reasons) return null;
  return <section className="mx-5 mt-4 rounded-control border border-line p-3" aria-label="Try agent control" data-testid="practice-agent-gate">
    <h2 className="font-semibold">Try the agent controls with a made-up action</h2>
    <p className="mt-1 text-small text-muted">Simulated practice only. Change the example to see why the acting-alone gate would wait for a person. No setting changes, proposal, message or event are recorded. This is not permission to act; other checks still apply.</p>
    <div className="mt-2 flex flex-wrap gap-3">
      <label className="text-small">Example action <select className="ml-1 rounded-control border border-line bg-bg p-1" value={choices.action} onChange={(e) => setChoices({ ...choices, action: e.target.value as PracticeAgentChoices['action'] })}><option value="post">Post a made-up message</option><option value="draft">Question for a client</option></select></label>
      <label className="text-small">Example mode <select className="ml-1 rounded-control border border-line bg-bg p-1" value={choices.mode} onChange={(e) => setChoices({ ...choices, mode: e.target.value as PracticeAgentChoices['mode'] })}><option value="shadow">Shadow</option><option value="alone">Act alone</option></select></label>
      <label className="text-small">Example limit <select className="ml-1 rounded-control border border-line bg-bg p-1" value={choices.hasLimit ? 'set' : 'none'} onChange={(e) => setChoices({ ...choices, hasLimit: e.target.value === 'set' })}><option value="none">None</option><option value="set">A limit for this free action</option></select></label>
      <label className="text-small">Example runner <select className="ml-1 rounded-control border border-line bg-bg p-1" value={choices.runner} onChange={(e) => setChoices({ ...choices, runner: e.target.value as PracticeAgentChoices['runner'] })}><option value="page">Page open</option><option value="worker">Background worker</option></select></label>
    </div>
    <div className="mt-2 text-small" aria-live="polite" data-testid="practice-agent-gate-result">
      <p className="font-semibold">Acting-alone checks · simulated</p>
      {reasons.length ? <ul className="list-disc pl-5">{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : <p>The acting-alone gate found no reason to wait in this example. Other checks still apply.</p>}
      <p className="mt-1 text-muted">This invented example has no earned record; it does not use your team's settings or history.</p>
    </div>
  </section>;
}
