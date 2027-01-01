// Teach a routine (#1190): describe it, point at past cases, or build it from the list; see what it would have done on past
// cases beside what people did; and start it in shadow mode. Every rule is in the kernel (agents/taughtlist.ts, taught.ts):
// this screen only fills in the form.
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AGENT } from '@/kernel/ops';
import { AiError, getSample } from '@/kernel/ai';
import { readRoutine } from '@/kernel/aitasks';
import { CLIENTS, PARTIES } from '@/kernel/ref';
import { ruleName } from '@/kernel/rules';
import { rateText } from '@/kernel/metrics';
import { knowHow } from '@/kernel/knowhow';
import { REASON_LABEL } from '@/kernel/precedent';
import { MODE_LABEL } from '@/kernel/agents/contract';
import { filterTaughtRoutines, isStopped, modeOf, type TaughtRoutineQueue } from '@/kernel/agents/book';
import { actionText, backtest, didAbout, FEW_CASES, MODE_WORD, pastCases, stepText, teachErrors, type Backtest } from '@/kernel/agents/taught';
import { fromCases, readReply, routinePrompt, ruleReadRoutine } from '@/kernel/agents/taughtread';
import { patternOffers } from '@/kernel/taughtpattern';
import { CHECK_LABEL, deskFor, LAST_ONLY, LEG_MODES, MAX, projectRoutines, REASONS, SEVERITIES, stable, TAUGHT_ACTIONS, TRIGGERS, type Action, type ActionKind, type Check, type CheckKind, type Routine, type Step, type TaughtRoutine, type Trigger } from '@/kernel/agents/taughtlist';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { rel } from './format';

const FIELD = 'h-8 min-w-0 rounded-control border border-line bg-panel px-2 text-[16px] sm:text-body';
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const EMPTY: Routine = { name: '', words: '', on: [], steps: [{ checks: [], action: { kind: 'brief' } }] };
const newCheck = (kind: CheckKind): Check =>
  kind === 'open' || kind === 'asked' ? { kind, hours: 24 } : kind === 'severity' ? { kind, atLeast: 'high' } : kind === 'client' || kind === 'carrier' ? { kind, ids: [] } : kind === 'mode' ? { kind, mode: 'road' } : kind === 'moved' || kind === 'pod' ? { kind, yes: kind === 'pod' } : { kind: 'unassigned' };
const newAction = (kind: ActionKind, me: string): Action => (kind === 'note' ? { kind, text: '' } : kind === 'assign' ? { kind, who: me } : kind === 'close' ? { kind, reason: 'NO_ACTION_NEEDED' } : { kind });
type Way = 'words' | 'cases' | 'hand';
const WAYS: [Way, string][] = [['words', 'Describe it'], ['cases', 'Show past cases'], ['hand', 'Build it by hand']];

export function TeachRoutine({ onDesk }: { onDesk: () => void }) {
  const k = useKernel();
  const people = useMemo(() => [{ id: k.me, name: k.nameOf(k.me) }, ...k.mentionCandidates], [k.me, k.nameOf, k.mentionCandidates]);
  const [way, setWay] = useState<Way>('words');
  const [form, setForm] = useState<Routine>(EMPTY);
  const [shown, setShown] = useState(false);
  const [left, setLeft] = useState<string[]>([]);
  const [replaces, setReplaces] = useState<TaughtRoutine | null>(null);
  const [test, setTest] = useState<{ key: string; b: Backtest } | null>(null);
  const [busy, setBusy] = useState<'read' | 'test' | 'start' | 'retire' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const editor = useRef<HTMLElement>(null);
  const taught = useMemo(() => [...projectRoutines(k.events).values()].reverse(), [k.events]);
  const offers = useMemo(() => (k.role === 'viewer' ? [] : patternOffers(k.me, k.agentFacts(), k.now, people.map((p) => p.id))), [k.events, k.exceptions, k.me, k.now, k.role, people]); // eslint-disable-line react-hooks/exhaustive-deps
  const used = taught.filter((t) => !t.retired);
  const [queue, setQueue] = useState<TaughtRoutineQueue>('all');
  const shownUsed = filterTaughtRoutines(
    used.map((t) => ({ t, stopped: isStopped(k.agentBook, t.id), mode: modeOf(k.agentBook, t.id) })),
    queue,
  ).map((r) => r.t);
  const key = stable([form.on, form.steps]);
  const tested = test?.key === key ? test.b : null;
  const can = k.role !== 'viewer';

  const act = async (what: NonNullable<typeof busy>, fn: () => Promise<void> | void) => {
    setBusy(what);
    setErr(null);
    setSaid(null);
    await new Promise((r) => setTimeout(r, 20)); // lets the button show that it is at work before the test begins
    try {
      await fn();
    } catch (e) {
      setErr((e as Error)?.message || 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  };
  const open = (r: Routine, dropped: string[] = []) => {
    setForm(r.steps.length ? r : { ...r, steps: EMPTY.steps });
    setLeft(dropped);
    setTest(null);
    setErr(null);
    setShown(true);
    setTimeout(() => editor.current?.scrollIntoView({ block: 'start' }), 30);
  };
  const read = () =>
    act('read', async () => {
      try {
        if (!(await getSample())) throw new AiError('unavailable', '');
        const r = readReply(await readRoutine(routinePrompt(form.words)), form.words, people);
        open({ ...r.routine, words: form.words }, r.left);
      } catch (e) {
        // no Claude, or it failed: the description read by fixed words, into the same lists
        const r = ruleReadRoutine(form.words, people);
        open({ ...r.routine, words: form.words }, r.left);
        setErr(`${e instanceof AiError && e.message ? `${e.message} ` : 'Claude is not available. '}The steps below are rule-read from your words; check every one before testing, or build them from the list.`);
      }
    });
  const runTest = () =>
    act('test', () => {
      const f = k.agentFacts();
      const bad = teachErrors(form, { facts: f, people: people.map((p) => p.id) }, replaces?.id);
      if (bad.length) throw new Error(bad.join(' '));
      setTest({ key, b: backtest(form, f, Date.now()) });
    });
  const start = () =>
    act('start', async () => {
      await k.teachRoutine(form, replaces?.id);
      setSaid(`“${form.name.trim()}” is on, in shadow mode. It shows nobody its answers until a person has decided the same case.`);
      setForm(EMPTY);
      setTest(null);
      setShown(false);
      setLeft([]);
      setReplaces(null);
    });
  const step = (i: number, s: Step) => setForm({ ...form, steps: form.steps.map((x, j) => (j === i ? s : x)) });

  return (
    <div className="scroll-y relative h-full bg-bg" aria-label="Teach a routine">
      <PageHead title={used.length ? `${used.length} taught ${used.length === 1 ? 'routine' : 'routines'} in use` : 'Teach an agent a routine'} eyebrow="Agents" sub="Say how you handle a kind of exception. A desk does the same, in shadow mode first.">
        {used.length > 0 && <Btn kind="line" onClick={onDesk}>Open Everyday work</Btn>}
      </PageHead>
      {k.workspace === 'sandbox' && <p className="px-5 pt-3 text-small text-amber">Practice data: the past cases here are simulated.</p>}
      <div className="px-5 pt-3">
        <Intro
          className="text-muted"
          more="It takes the first step that fits a case, once for each case. It can draft a chase to a carrier, give a case to a colleague, propose a note or closing the case, or hand it to a person. It works in shadow mode until an admin moves it on in Everyday work, with limits at zero. If you change its steps it is a new routine: back in shadow, with nothing earned."
        >
          A routine is made only from the triggers, checks and actions on a fixed list. It cannot send a message, contact a client or spend money.
        </Intro>
      </div>
      {can && !shown && offers.map((o) => (
        <section key={o.key} aria-label="A routine you could teach" className="mx-5 mt-3 max-w-[920px] rounded-card border border-line bg-raise p-3 shadow-rest">
          <h2 className="text-body font-semibold">You handle {ruleName(o.trigger).toLowerCase()} the same way most times</h2>
          <p className="mt-1 text-body text-muted">In {o.acted} of your last {o.cases} such cases{o.simulated ? ' (simulated)' : ''} you chose to {actionText(o.routine.steps[0].action, k.nameOf)}. Teach that as a routine? Nothing runs until you check the steps, test it on past cases and start it in shadow mode; anything to a carrier still waits for a person.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Btn kind="solid" onClick={() => open(o.routine)}>Show me the steps</Btn>
            <Btn onClick={() => void k.record({ type: 'HABIT_SET', key: o.key, state: 'no' }, 'habit', `${k.me}:${o.key}:${Date.now()}`)}>No thanks</Btn>
          </div>
        </section>
      ))}
      {said && <p role="status" className="mx-5 mt-3 rounded-card border border-line bg-raise px-3 py-2 text-body text-ok">{said}</p>}
      {!can ? (
        <p className="px-5 pt-4 text-body text-muted">Viewers can see the routines but not teach one.</p>
      ) : (
        <section aria-label="How to teach it">
          <SectionHead title={replaces ? `Change “${replaces.routine.name}”` : 'New routine'} note={replaces && <button type="button" className="text-ai hover:underline" onClick={() => (setReplaces(null), setForm(EMPTY), setShown(false), setTest(null))}>Leave it as it is</button>} />
          <div className="px-5">
            <div role="group" aria-label="Way to teach it" className="flex max-w-[460px] overflow-hidden rounded-control border border-line">
              {WAYS.map(([w, label]) => (
                <button key={w} type="button" aria-pressed={way === w} onClick={() => { setWay(w); if (w === 'hand' && !shown) open(form); }} className={cx('min-h-8 flex-1 px-1.5 text-small', way === w ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                  {label}
                </button>
              ))}
            </div>
            {way === 'words' && (
              <div className="mt-3 max-w-[760px]">
                <label className="block text-small text-muted">
                  In your own words
                  <textarea value={form.words} maxLength={MAX.words} rows={3} onChange={(e) => setForm({ ...form, words: e.target.value })} placeholder="When a truck goes quiet, ask the carrier. If nothing has come after 6 hours, give it to me." className="mt-1 block w-full rounded-control border border-line bg-raise px-2.5 py-2 text-[16px] text-ink sm:text-body" />
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Btn kind="ai" busy={busy === 'read'} disabled={!!busy || form.words.trim().length < 10} onClick={read}>Turn into steps with Claude</Btn>
                  <span className="text-small text-muted">You check and edit every step.</span>
                </div>
              </div>
            )}
            {way === 'cases' && <PastCases people={people} onSteps={(r, dropped) => open({ ...r, words: form.words }, dropped)} />}
          </div>
        </section>
      )}
      {err && !shown && <p role="alert" className="px-5 pt-2 text-body text-red">{err}</p>}

      {can && shown && (
        <section ref={editor} aria-label="Steps of the routine">
          <SectionHead title="Its steps" note={`Work for the ${AGENT[deskFor(form)].name}`} />
          <div className="max-w-[920px] space-y-3 px-5">
            {left.length > 0 && (
              <div className="rounded-card border border-line bg-amberbg px-3 py-2 text-body" role="status">
                <div className="font-medium">Left out or worth checking</div>
                <ul className="mt-0.5 list-disc pl-4 text-small">{left.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            )}
            <label className="block text-small text-muted">
              Name
              <input value={form.name} maxLength={MAX.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Quiet trucks" className={cx(FIELD, 'mt-1 block w-full max-w-[420px] bg-raise text-ink')} />
            </label>
            <fieldset>
              <legend className="text-small text-muted">Starts when this kind of exception is open (up to {MAX.on})</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {TRIGGERS.map((t) => {
                  const on = form.on.includes(t);
                  return (
                    <button key={t} type="button" aria-pressed={on} disabled={!on && form.on.length >= MAX.on} onClick={() => setForm({ ...form, on: on ? form.on.filter((x) => x !== t) : [...form.on, t] })} className={cx('min-h-7 rounded-control border px-2 text-small disabled:opacity-40', on ? 'border-ink bg-ink text-bg' : 'border-line bg-raise hover:bg-hover')}>
                      {ruleName(t)}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <ol className="space-y-2">
              {form.steps.map((s, i) => (
                <StepCard key={i} i={i} n={form.steps.length} s={s} people={people} me={k.me} onChange={(v) => step(i, v)} onRemove={() => setForm({ ...form, steps: form.steps.filter((_, j) => j !== i) })} onUp={() => setForm({ ...form, steps: form.steps.map((x, j) => (j === i - 1 ? form.steps[i] : j === i ? form.steps[i - 1] : x)) })} />
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-2">
              {form.steps.length < MAX.steps && <Btn kind="line" onClick={() => setForm({ ...form, steps: LAST_ONLY.has(form.steps[form.steps.length - 1]?.action.kind) ? [...form.steps.slice(0, -1), { checks: [], action: { kind: 'chase' } }, ...form.steps.slice(-1)] : [...form.steps, { checks: [], action: { kind: 'brief' } }] })}>Add a step</Btn>}
              <Btn kind={tested ? 'line' : 'solid'} busy={busy === 'test'} disabled={!!busy} onClick={runTest}>Test on past cases</Btn>
            </div>
            {err && <p role="alert" className="text-body text-red">{err}</p>}
          </div>
          {tested && <TestResult b={tested} nameOf={k.nameOf} />}
          {tested && (
            <div className="flex flex-wrap items-center gap-2 px-5 pt-3">
              <Btn kind="solid" busy={busy === 'start'} disabled={!!busy} onClick={start}>Start in shadow mode</Btn>
              <span className="text-small text-muted">{replaces ? 'The old version goes out of use. ' : ''}Limits start at zero. An admin decides if it ever does more.</span>
            </div>
          )}
        </section>
      )}

      <section aria-label="Taught routines" className="pb-10">
        <SectionHead title="In use" />
        {!used.length ? (
          <p className="px-5 text-body text-muted">No routine yet. Once started it appears here, and in Everyday work under the desk whose work it is.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 px-5 pb-2">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: in-use routines needing a look'],
                  ['stopped', 'Stopped', 'Queue: in-use routines that are stopped'],
                  ['alone', 'Acts alone', 'Queue: in-use routines set to act alone'],
                  ['propose', 'Proposes', 'Queue: in-use routines that propose'],
                  ['shadow', 'Shadow or off', 'Queue: in-use routines in shadow or off'],
                  ['all', 'All in use', 'Queue: every routine in use'],
                ] as [TaughtRoutineQueue, string, string][]
              ).map(([q, label, aria]) => (
                <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="text-[12px] text-muted">
                {shownUsed.length} of {used.length} shown
              </span>
            </div>
            {!shownUsed.length && <p className="px-5 pb-2 text-body text-muted">No routines in this queue.</p>}
            <ul className="space-y-2 px-5">
              {shownUsed.map((t) => (
              <li key={t.id} className="max-w-[920px] rounded-card border border-line bg-raise p-3 shadow-rest" aria-label={t.routine.name}>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h3 className="text-body font-semibold">{t.routine.name}</h3>
                  <span className={cx('rounded-label px-1.5 py-0.5 text-label font-medium', isStopped(k.agentBook, t.id) ? 'bg-redbg text-red' : modeOf(k.agentBook, t.id) === 'alone' ? 'bg-amberbg text-amber' : 'bg-hover text-muted')}>{isStopped(k.agentBook, t.id) ? 'Stopped' : MODE_LABEL[modeOf(k.agentBook, t.id)]}</span>
                  <span className="text-small text-muted sm:ml-auto">{AGENT[deskFor(t.routine)].name} · taught by {t.by === k.me ? 'you' : k.nameOf(t.by)}, {rel(t.at, k.now) === 'now' ? 'just now' : rel(t.at, k.now)}</span>
                </div>
                <p className="mt-1 text-small text-muted">Starts on: {t.routine.on.map(ruleName).join(', ')}</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-body">{t.routine.steps.map((s, i) => <li key={i}>{cap(stepText(s, k.nameOf))}</li>)}</ol>
                <p className="mt-1.5 text-small text-muted">
                  Tested on {t.tested.replayed} past {t.tested.replayed === 1 ? 'case' : 'cases'}{t.tested.simulated ? ' (simulated)' : ''}: {t.tested.acted ? `people did the same in ${rateText(t.tested.same, t.tested.acted)} of those it would have acted on` : 'it would have done nothing in them'}.
                </p>
                {can && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Btn kind="line" disabled={!!busy} onClick={() => (setReplaces(t), setWay('hand'), open(t.routine))}>Change<span className="sr-only"> {t.routine.name}</span></Btn>
                    <Btn disabled={!!busy} busy={busy === 'retire'} onClick={() => act('retire', async () => { await k.retireRoutine(t.id); setSaid(`“${t.routine.name}” is out of use.`); })}>Take out of use</Btn>
                  </div>
                )}
              </li>
              ))}
            </ul>
          </>
        )}
        {taught.length > used.length && <p className="px-5 pt-2 text-small text-muted">Out of use: {taught.filter((t) => t.retired).slice(0, 8).map((t) => `${t.routine.name} (${rel(t.retired!.at, k.now)}${t.retired!.replacedBy ? ', replaced' : ''})`).join(', ')}.</p>}
      </section>
    </div>
  );
}

type People = { id: string; name: string }[];
function StepCard({ i, n, s, people, me, onChange, onRemove, onUp }: { i: number; n: number; s: Step; people: People; me: string; onChange: (s: Step) => void; onRemove: () => void; onUp: () => void }) {
  const a = s.action;
  const setCheck = (j: number, c: Check) => onChange({ ...s, checks: s.checks.map((x, y) => (y === j ? c : x)) });
  const free = (Object.keys(CHECK_LABEL) as CheckKind[]).filter((c) => !s.checks.some((x) => x.kind === c));
  const L = `Step ${i + 1}: `;
  return (
    <li className="rounded-card border border-line bg-raise p-3 shadow-rest" aria-label={`Step ${i + 1}`}>
      <div className="flex items-center gap-2">
        <span className="text-body font-semibold">Step {i + 1}</span>
        <span className="ml-auto flex gap-1">
          {i > 0 && <Btn onClick={onUp}>Move up</Btn>}
          {n > 1 && <Btn onClick={onRemove}>Remove</Btn>}
        </span>
      </div>
      <div className="mt-1.5 space-y-1.5">
        {s.checks.map((c, j) => (
          <div key={c.kind} className="flex flex-wrap items-center gap-2">
            <span className="w-6 text-small text-muted">{j ? 'and' : 'If'}</span>
            <span className="text-body">{CHECK_LABEL[c.kind]}</span>
            {(c.kind === 'open' || c.kind === 'asked') && (
              <label className="flex items-center gap-1.5 text-body">
                <input type="number" min={1} max={MAX.hours} value={c.hours || ''} aria-label={`${L}hours`} onChange={(e) => setCheck(j, { ...c, hours: Math.round(Number(e.target.value)) })} className={cx(FIELD, 'w-20 text-right')} /> hours
              </label>
            )}
            {c.kind === 'severity' && <Pick label={`${L}severity`} value={c.atLeast} options={SEVERITIES.map((v) => [v, v])} onChange={(v) => setCheck(j, { ...c, atLeast: v as typeof c.atLeast })} />}
            {c.kind === 'mode' && <Pick label={`${L}how it travels`} value={c.mode} options={LEG_MODES.map((v) => [v, MODE_WORD[v]])} onChange={(v) => setCheck(j, { ...c, mode: v as typeof c.mode })} />}
            {(c.kind === 'moved' || c.kind === 'pod') && <Pick label={`${L}yes or no`} value={c.yes ? 'yes' : 'no'} options={[['yes', 'yes'], ['no', 'no']]} onChange={(v) => setCheck(j, { ...c, yes: v === 'yes' })} />}
            {(c.kind === 'client' || c.kind === 'carrier') && (
              <span className="flex flex-wrap items-center gap-1.5">
                {c.ids.map((id) => {
                  const name = (c.kind === 'client' ? CLIENTS : PARTIES).find((x) => x.id === id)?.name ?? id;
                  return <button key={id} type="button" className="rounded-control border border-line px-1.5 py-0.5 text-small hover:bg-hover" aria-label={`Take ${name} off`} onClick={() => setCheck(j, { ...c, ids: c.ids.filter((x) => x !== id) })}>{name} ×</button>;
                })}
                {c.ids.length < MAX.ids && <Pick label={`${L}${c.kind}`} value="" options={[['', c.ids.length ? 'or…' : 'Choose…'], ...(c.kind === 'client' ? CLIENTS : PARTIES).filter((x) => !c.ids.includes(x.id)).map((x) => [x.id, x.name] as [string, string])]} onChange={(v) => v && setCheck(j, { ...c, ids: [...c.ids, v] })} />}
              </span>
            )}
            <Btn onClick={() => onChange({ ...s, checks: s.checks.filter((_, y) => y !== j) })}>Remove<span className="sr-only"> this check</span></Btn>
          </div>
        ))}
        {s.checks.length < MAX.checks && free.length > 0 && <Pick label={`${L}add a check`} value="" options={[['', s.checks.length ? 'Add a check…' : 'Every such case. Add a check…'], ...free.map((c) => [c, CHECK_LABEL[c]] as [string, string])]} onChange={(v) => v && onChange({ ...s, checks: [...s.checks, newCheck(v as CheckKind)] })} />}
        <div className="flex flex-wrap items-center gap-2 border-t border-line2 pt-2">
          <span className="w-6 text-small text-muted">Do</span>
          <Pick label={`${L}action`} value={a.kind} options={(Object.keys(TAUGHT_ACTIONS) as ActionKind[]).filter((x) => i === n - 1 || !LAST_ONLY.has(x) || x === a.kind).map((x) => [x, TAUGHT_ACTIONS[x].label])} onChange={(v) => onChange({ ...s, action: newAction(v as ActionKind, me) })} />
          {a.kind === 'assign' && <Pick label={`${L}colleague`} value={a.who} options={people.map((p) => [p.id, p.id === me ? `${p.name} (you)` : p.name])} onChange={(v) => onChange({ ...s, action: { kind: 'assign', who: v } })} />}
          {a.kind === 'close' && <Pick label={`${L}reason`} value={a.reason} options={REASONS.map((r) => [r, REASON_LABEL[r]])} onChange={(v) => onChange({ ...s, action: { kind: 'close', reason: v as typeof a.reason } })} />}
          {a.kind === 'note' && <input value={a.text} maxLength={MAX.note} aria-label={`${L}note`} placeholder="The note to write" onChange={(e) => onChange({ ...s, action: { kind: 'note', text: e.target.value } })} className={cx(FIELD, 'flex-1 basis-[240px]')} />}
          <span className="text-small text-muted">{TAUGHT_ACTIONS[a.kind].alone ? 'A person approves, until an admin says otherwise' : 'A person always decides'}</span>
        </div>
      </div>
    </li>
  );
}
const Pick = ({ label, value, options, onChange }: { label: string; value: string; options: (readonly [string, string])[]; onChange: (v: string) => void }) => (
  <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cx(FIELD, 'max-w-full')}>
    {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
  </select>
);

/** Teaching by example: past cases of one kind, those behind the team's playbook draft ticked to begin with (#547). */
function PastCases({ people, onSteps }: { people: People; onSteps: (r: Routine, left: string[]) => void }) {
  const k = useKernel();
  const f = useMemo(() => k.agentFacts(), [k.events, k.exceptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => TRIGGERS.map((t) => [t, pastCases([t], f, Date.now()).length] as const).filter(([, n]) => n), [f]);
  const drafts = useMemo(() => new Map(knowHow({ events: k.events, exceptions: k.exceptions, practice: k.canSimulate }).drafts.map((d) => [d.topic, d])), [k.events, k.exceptions, k.canSimulate]);
  const [kind, setKind] = useState<Trigger | ''>('');
  const rule = kind || counts[0]?.[0];
  const [picked, setPicked] = useState<Set<string> | null>(null);
  if (!rule) return <p className="mt-3 text-body text-muted">No past case to learn from yet: nobody has closed an exception{k.canSimulate ? '. My work → Playbook drafts can fill in practice handling' : ''}. Build it by hand instead.</p>;
  const draft = drafts.get(rule);
  const cases = pastCases([rule], f, Date.now());
  const first = new Set(draft?.cases.map((c) => c.id));
  const list = [...cases.filter((c) => first.has(c.id)), ...cases.filter((c) => !first.has(c.id))].slice(0, 12);
  const on = picked ?? new Set(list.filter((c) => first.has(c.id)).map((c) => c.id));
  const chosen = list.filter((c) => on.has(c.id));
  return (
    <div className="mt-3 max-w-[920px]">
      <label className="flex flex-wrap items-center gap-2 text-small text-muted">
        Kind of exception
        <Pick label="Kind of exception" value={rule} options={counts.map(([t, n]) => [t, `${ruleName(t)} (${n})`])} onChange={(v) => (setKind(v as Trigger), setPicked(null))} />
      </label>
      <p className="mt-2 text-small text-muted">{draft ? 'Ticked: cases behind the team’s playbook draft for this kind, handled by experienced colleagues.' : 'Tick the cases that were handled the way you want.'}</p>
      <ul className="mt-1.5 divide-y divide-[color:var(--line2)] rounded-card border border-line bg-raise">
        {list.map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 text-body hover:bg-hover">
              <input type="checkbox" className="mt-1" checked={on.has(c.id)} onChange={() => { const s = new Set(on); if (!s.delete(c.id)) s.add(c.id); setPicked(s); }} />
              <span className="min-w-0">
                <span className="mono">{k.shipments.get(c.shipmentId ?? '')?.plan.ref ?? k.archived.get(c.shipmentId ?? '')?.plan.ref ?? c.shipmentId}</span> <span className="text-small text-muted">{day(c.openedAt)}{c.practice ? ' · simulated' : ''}</span>
                <span className="block text-small text-muted">People {[...new Set(didAbout(c, f).map((d) => d.what))].join(', ') || 'left nothing on record'}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn kind="line" disabled={!chosen.length} onClick={() => { const r = fromCases(chosen, f, people); onSteps(r.routine, r.left); }}>{chosen.length ? `Make steps from ${chosen.length} ${chosen.length === 1 ? 'case' : 'cases'}` : 'Make steps'}</Btn>
        <span className="text-small text-muted">Steps that at least half of them share.</span>
      </div>
    </div>
  );
}

function TestResult({ b, nameOf }: { b: Backtest; nameOf: (id: string) => string }) {
  const [all, setAll] = useState(false);
  const acted = b.replays.filter((x) => x.would.length);
  const differed = acted.filter((x) => !x.same);
  const rows = [...differed, ...acted.filter((x) => x.same)];
  return (
    <section aria-label="Test on past cases" className="mt-4 border-t border-line">
      <SectionHead title={!b.cases ? 'No past case to test it on' : !b.acted ? 'It would have done nothing in the past cases' : `It would have acted in ${b.acted} of ${b.replayed} past cases`} note={b.from != null && b.to != null ? `${day(b.from)} to ${day(b.to)}${b.simulated ? ', simulated' : ''}` : undefined} />
      {b.cases > 0 && (
        <div className="stat-row grid grid-cols-2 border-y border-line bg-panel lg:grid-cols-4">
          <Stat label="Past cases replayed" value={b.replayed} sub={b.replayed < b.cases ? `${b.cases - b.replayed} more lack something a check needs` : b.found > b.cases ? `The latest of ${b.found}` : undefined} />
          <Stat label="It would have acted" value={b.acted} />
          <Stat label="People did the same" value={b.acted ? b.same : '–'} sub={b.acted ? rateText(b.same, b.acted) : undefined} />
          <Stat label="People did something else" value={b.acted - b.same} />
        </div>
      )}
      <p className={cx('px-5 pt-3 text-body', b.acted < FEW_CASES ? 'text-amber' : 'text-muted')}>
        {!b.cases
          ? 'Nobody has closed an exception of this kind, so nothing here says whether it works. Shadow mode will show that as cases come in.'
          : b.acted < FEW_CASES
            ? `This rests on ${b.acted} ${b.acted === 1 ? 'case' : 'cases'}, too few to judge by. Let it run in shadow mode for longer.`
            : 'Agreeing with people is not proof that either was right.'}
      </p>
      {rows.length > 0 && (
        <ul className="mx-5 mt-2 divide-y divide-[color:var(--line2)] rounded-card border border-line bg-raise" aria-label="Past cases it would have acted on">
          {rows.slice(0, all ? 100 : 6).map((x) => (
            <li key={x.case.id} className="grid gap-x-4 gap-y-0.5 px-3 py-2 text-body md:grid-cols-[150px_1fr_1fr_90px]">
              <span className="mono">{x.ref}</span>
              <span><span className="text-muted">It would: </span>{x.would.map((w) => `${actionText(w.action, nameOf)} after ${Math.max(0, Math.round((w.at - x.case.openedAt) / 36e5))} h`).join(', then ')}</span>
              <span><span className="text-muted">People: </span>{x.didText}</span>
              <span className={cx('text-small', x.same ? 'text-ok' : 'text-amber')}>{x.same ? 'The same' : 'Different'}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 6 && <div className="px-5 pt-2"><Btn onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Btn></div>}
      <p className="px-5 pt-2 text-small text-muted">The routine sees only what was on record at each moment. Cases handled by anyone who opted out of being an example are left out.</p>
    </section>
  );
}
