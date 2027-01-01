import { useMemo, useState } from 'react';
import { capaEffectiveness, capaSummary, VERDICT_TEXT } from '@/kernel/metrics';
import { filterCapaCases, observationProblem, projectCapa, type CapaCase, type CapaEvent, type CapaObservation, type CapaQueue, type CapaSource } from '@/kernel/capa';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { Btn, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

type Payload = { type: string } & Record<string, unknown>;
const field = 'rounded border border-line bg-raise px-2 py-1 text-[12px]';
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const pct = (v: number | null | undefined) => v == null || !Number.isFinite(v) ? '—' : `${Math.round(v * 100)}%`;

export function CapaView() {
  const k = useKernel(), ui = useUi();
  const cases = useMemo(() => projectCapa(k.events), [k.events]);
  const [title, setTitle] = useState(''), [source, setSource] = useState<CapaSource>('exception'), [reference, setReference] = useState('');
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<CapaQueue>('all');
  const allCases = [...cases.values()].sort((a, b) => b.openedAt - a.openedAt);
  const queueOptions: readonly QueueOption<CapaQueue>[] = ([
    ['all', 'All', 'Queue: every quality case'],
    ['awaiting', 'Awaiting check', 'Queue: cases awaiting an effectiveness check'],
    ['overdue', 'Overdue actions', 'Queue: cases with overdue actions'],
    ['reviewed', 'Reviewed', 'Queue: reviewed cases'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterCapaCases(allCases, v, k.now).length]);
  const shown = queueShown(allCases, filterCapaCases(allCases, queue, k.now), queueOptions.map((o) => o[3]));
  const record = async (e: CapaEvent, key: string) => k.record(e as unknown as Payload, 'capa', key);
  const open = async () => {
    if (!title.trim() || !reference.trim()) { setMsg('Give the problem and its source reference.'); return; }
    const id = uid();
    try { await record({ type: 'CAPA_OPENED', caseId: id, title: title.trim(), sourceKind: source, sourceRef: reference.trim(), simulated: k.workspace === 'sandbox' }, `${id}:open`); setTitle(''); setReference(''); setMsg('Case recorded.'); }
    catch (e) { setMsg((e as Error).message); }
  };
  const practice = async () => {
    if (!k.canSimulate) return;
    const id = `practice-${uid()}`, actionId = `${id}-action`;
    const example = k.exceptions[0];
    try {
      await record({ type: 'CAPA_OPENED', caseId: id, title: example ? `Practice: ${example.title}` : 'Practice: repeated late status updates', sourceKind: 'exception', sourceRef: example?.id ?? 'Simulated recurring exception', simulated: true }, `${id}:open`);
      await record({ type: 'CAPA_CAUSE_SET', caseId: id, whys: ['Updates arrive late', 'The handover is not checked'], fishbone: 'Process: no handover check (practice assumption)' }, `${id}:cause`);
      await record({ type: 'CAPA_ACTION_ADDED', caseId: id, action: { id: actionId, text: 'Add a handover check', owner: 'Practice owner', kind: 'corrective', dueAt: Date.now() + 864e5 } }, `${id}:action`);
      setMsg('Practice case added. Close its action, then record the practice counts shown below.');
    } catch (e) { setMsg((e as Error).message); }
  };
  return <section className="scroll-y h-full text-body" aria-label="Quality improvement">
    <PageHead
      title="Quality and improvement"
      sub={
        <>
          <div className="max-w-[90ch]">Record a problem, its source, causes and actions. A later check compares counts a person supplies with their evidence; nothing is sent or changed outside this page.</div>
          {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice workspace: sample cases and their counts are simulated.</div>}
        </>
      }
    />
    <div className="space-y-3 px-5 py-4">
    <div className="flex flex-wrap gap-2">
      <input className={field} aria-label="Problem" placeholder="Problem" value={title} onChange={(e) => setTitle(e.target.value)} />
      <select className={field} aria-label="Source type" value={source} onChange={(e) => setSource(e.target.value as CapaSource)}><option value="exception">Exception</option><option value="claim">Claim</option><option value="audit">Audit</option><option value="complaint">Client complaint</option></select>
      {source === 'exception' && k.exceptions.length > 0 && <select className={field} aria-label="Choose an existing exception" value="" onChange={(e) => { const found = k.exceptions.find((x) => x.id === e.target.value); if (found) { setReference(found.id); if (!title.trim()) setTitle(found.title); } }}><option value="">Choose an exception</option>{k.exceptions.map((x) => <option key={x.id} value={x.id}>{x.title} · {x.id}</option>)}</select>}
      <input className={field} aria-label="Source reference" placeholder="Source ID or reference" value={reference} onChange={(e) => setReference(e.target.value)} />
      <Btn kind="solid" disabled={!k.can('CAPA_OPENED')} onClick={() => void open()}>Open case</Btn>
      {k.canSimulate && <Btn kind="line" disabled={!k.can('CAPA_OPENED')} onClick={() => void practice()}>Add practice case</Btn>}
      <Btn kind="line" onClick={() => ui.go('mywork')}>Open playbook drafts</Btn>
    </div>
    <p className="text-muted">References are entered by a person and are not verified here. A playbook draft is reviewed separately in My work.</p>
    {cases.size > 0 && (() => { const sum = capaSummary(cases.values(), k.now); return (
      <p className="text-muted" data-testid="capa-summary">
        {sum.awaitingCheck} case{sum.awaitingCheck === 1 ? '' : 's'} awaiting an effectiveness check
        {sum.overdueActions ? ` · ${sum.overdueActions} open action${sum.overdueActions === 1 ? '' : 's'} overdue` : ''}
        {sum.dueSoonActions ? ` · ${sum.dueSoonActions} due within 7 days` : ''}
        {sum.reviewed ? ` · ${sum.improved} of ${sum.reviewed} reviewed improved, ${sum.noClearChange} no clear change, ${sum.worse} worse${sum.medianDaysToClose != null ? `, median ${sum.medianDaysToClose.toLocaleString('en-IN', { maximumFractionDigits: 1 })} days to close the actions` : ''}` : ' · none reviewed yet'}
      </p> ); })()}
    {msg && <p role="status">{msg}</p>}
    {cases.size > 0 && <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={cases.size} shown={shown.length} groupLabel="Show cases" className="" />}
    {shown.map((c) => <Case key={c.id} c={c} />)}
    {!cases.size && <p className="text-muted">No quality cases recorded.</p>}
    {cases.size > 0 && !shown.length && <p className="text-muted">No cases in this queue.</p>}
    </div>
  </section>;
}

function Case({ c }: { c: CapaCase }) {
  const k = useKernel();
  const [why, setWhy] = useState(c.whys.join('\n')), [fishbone, setFishbone] = useState(c.fishbone);
  const [action, setAction] = useState(''), [owner, setOwner] = useState(''), [due, setDue] = useState(''), [kind, setKind] = useState<'corrective' | 'preventive'>('corrective');
  const [plan, setPlan] = useState(c.plan), [doing, setDoing] = useState(c.doText), [check, setCheck] = useState(c.check), [act, setAct] = useState(c.act);
  const [bt, setBt] = useState(''), [ba, setBa] = useState(''), [at, setAt] = useState(''), [aa, setAa] = useState(''), [be, setBe] = useState(''), [ae, setAe] = useState('');
  const [msg, setMsg] = useState('');
  const put = async (e: CapaEvent, step: string) => {
    try { await k.record(e as unknown as Payload, 'capa', `${c.id}:${step}:${uid()}`); setMsg('Recorded.'); }
    catch (err) { setMsg((err as Error).message); }
  };
  const add = () => {
    const dueAt = Date.parse(`${due}T12:00:00Z`);
    if (!action.trim() || !owner.trim() || !Number.isFinite(dueAt)) { setMsg('Enter the action, owner and due date.'); return; }
    void put({ type: 'CAPA_ACTION_ADDED', caseId: c.id, action: { id: uid(), text: action.trim(), owner: owner.trim(), dueAt, kind } }, 'action');
  };
  const review = () => {
    if ([bt, ba, at, aa].some((v) => !v.trim())) { setMsg('Enter all four counts, including zero where appropriate.'); return; }
    const before: CapaObservation = { total: Number(bt), affected: Number(ba), evidence: be };
    const after: CapaObservation = { total: Number(at), affected: Number(aa), evidence: ae };
    const problem = observationProblem(before) || observationProblem(after);
    if (problem || !c.actions.some((a) => a.closedAt != null)) { setMsg(problem ?? 'Close an action before its effectiveness check.'); return; }
    void put({ type: 'CAPA_REVIEWED', caseId: c.id, before, after }, 'review');
  };
  const result = c.review && capaEffectiveness(c.review.before, c.review.after);
  return <article className="space-y-2 rounded border border-line p-3" aria-label={`Quality case ${c.title}`}>
    <h3 className="font-medium">{c.title} {c.simulated && <span className="text-amber">(simulated)</span>}</h3>
    <p className="text-muted">{c.source}: {c.sourceRef} · opened {day(c.openedAt)} by {k.nameOf(c.openedBy)}</p>
    <details><summary>Root cause: five whys and fishbone</summary><p>One why per line, up to five. Fishbone: record possible causes by people, process, equipment, materials, measurement or environment.</p>
      <textarea className={`${field} block w-full`} aria-label="Five whys" value={why} onChange={(e) => setWhy(e.target.value)} />
      <textarea className={`${field} block w-full`} aria-label="Fishbone causes" value={fishbone} onChange={(e) => setFishbone(e.target.value)} />
      <Btn kind="line" disabled={!k.can('CAPA_CAUSE_SET')} onClick={() => void put({ type: 'CAPA_CAUSE_SET', caseId: c.id, whys: why.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 5), fishbone }, 'cause')}>Save causes</Btn>
    </details>
    <div><strong>Actions</strong>{c.actions.map((a) => <p key={a.id}>{a.kind}: {a.text} · {a.owner} · due {day(a.dueAt)} {a.closedAt != null ? `· closed ${day(a.closedAt)} by ${k.nameOf(a.closedBy)}` : <Btn kind="line" disabled={!k.can('CAPA_ACTION_CLOSED')} onClick={() => void put({ type: 'CAPA_ACTION_CLOSED', caseId: c.id, actionId: a.id }, `close:${a.id}`)}>Close action</Btn>}</p>)}
      <div className="flex flex-wrap gap-1"><input className={field} aria-label="Action" placeholder="Action" value={action} onChange={(e) => setAction(e.target.value)} /><input className={field} aria-label="Action owner" placeholder="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} /><input className={field} aria-label="Action due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} /><select className={field} aria-label="Action kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="corrective">Corrective</option><option value="preventive">Preventive</option></select><Btn kind="line" disabled={!k.can('CAPA_ACTION_ADDED')} onClick={add}>Add action</Btn></div>
    </div>
    <details><summary>Improvement project: plan, do, check, act</summary><div className="grid gap-1 sm:grid-cols-2">{([['Plan', plan, setPlan], ['Do', doing, setDoing], ['Check', check, setCheck], ['Act', act, setAct]] as const).map(([label, value, set]) => <label key={label}>{label}<textarea className={`${field} block w-full`} value={value} onChange={(e) => set(e.target.value)} /></label>)}</div><Btn kind="line" disabled={!k.can('CAPA_A3_SET')} onClick={() => void put({ type: 'CAPA_A3_SET', caseId: c.id, plan, doText: doing, check, act }, 'a3')}>Save project</Btn></details>
    <details><summary>Effectiveness check</summary><p>Use comparable groups of shipments before and after the action, with the same rule and scope. Enter counts from the named evidence; these figures are not inferred from missing history.</p>
      {c.simulated && <p className="text-amber">Practice counts to enter: before 18 of 40, after 4 of 40. These are simulated, not measured.</p>}
      <div className="flex flex-wrap gap-1">{([['Before total', bt, setBt], ['Before affected', ba, setBa], ['After total', at, setAt], ['After affected', aa, setAa]] as const).map(([label, value, set]) => <label key={label}>{label}<input className={`${field} block w-24`} type="number" min="0" aria-label={label} value={value} onChange={(e) => set(e.target.value)} /></label>)}</div>
      <input className={field} aria-label="Before evidence" placeholder="Before evidence" value={be} onChange={(e) => setBe(e.target.value)} /> <input className={field} aria-label="After evidence" placeholder="After evidence" value={ae} onChange={(e) => setAe(e.target.value)} /> <Btn kind="line" disabled={!k.can('CAPA_REVIEWED')} onClick={review}>Record check</Btn>
    </details>
    {c.review && result && <p>Before {pct(result.before.value)} ({c.review.before.affected} of {c.review.before.total}; range {pct(result.before.lo)}–{pct(result.before.hi)}), after {pct(result.after.value)} ({c.review.after.affected} of {c.review.after.total}; range {pct(result.after.lo)}–{pct(result.after.hi)}): {VERDICT_TEXT[result.change.verdict]}. {c.simulated ? 'Simulated practice counts.' : 'Counts entered by a person.'} Sources: {c.review.before.evidence}; {c.review.after.evidence}.</p>}
    {msg && <p role="status">{msg}</p>}
  </article>;
}
