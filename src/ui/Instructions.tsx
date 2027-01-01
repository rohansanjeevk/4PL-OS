// Client handling instructions (#133): on the shipment and beside an exception at the step they belong to, with a
// tick when followed; and Orders → Handling instructions, where they are written down and the misses are counted.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { SCOPE_LABEL, STEPS, STEP_LABEL, dueFor, filterInstructions, instructionErrors, missedInstructions, projectInstructions, sampleInstructions, scopeText, type Due, type Instruction, type InstructionQueue, type MissRow, type ScopeKind, type InstructionStep } from '@/kernel/instructions';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Empty, PageHead, Stat } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { Def } from './Explore';
import { useUi } from './Shell';

const D = 864e5;
const pct = (v: number) => (Number.isFinite(v) ? `${(v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0)}%` : '—');
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const DefOf = ({ id }: { id: string }) => <Def name={OTHER_DEFINITIONS[id].name} text={OTHER_DEFINITIONS[id].definition} />;
const STATE: Record<Due['state'], { label: string; tone: string }> = {
  done: { label: 'Followed', tone: 'text-muted' },
  missed: { label: 'Missed', tone: 'text-amber' },
  due: { label: 'Due now', tone: 'font-medium' },
  later: { label: 'Later', tone: 'text-muted' },
};

/**
 * The instructions that apply to a shipment (or one leg of it), each at its step with a tick. Shows nothing where
 * none applies. `asOf` replays: only events up to then count.
 */
export function ShipmentInstructions({ s, legSeq, canWrite, asOf }: { s: ShipmentState; legSeq?: number; canWrite: boolean; asOf?: number | null }) {
  const k = useKernel();
  const now = asOf ?? k.now;
  const st = useMemo(() => projectInstructions(asOf == null ? k.events : k.events.filter((e) => e.occurredAt <= asOf)), [k.events, asOf]);
  const due = useMemo(() => dueFor(s, st, now, legSeq), [s, st, now, legSeq]);
  const [err, setErr] = useState<string | null>(null);
  if (!due.length) return null;
  const tick = async (d: Due, done: boolean) => {
    try {
      setErr(null);
      await k.record({ type: 'INSTRUCTION_DONE', sid: s.id, instructionId: d.instruction.id, legSeq: d.legSeq, done }, 'hi', `${s.id}:${d.instruction.id}:${d.legSeq}:${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const open = due.filter((d) => d.state === 'due' || d.state === 'missed').length;
  return (
    <section className={cx(legSeq == null ? 'border-b border-line px-4 py-3' : 'rounded-[4px] border border-line bg-raise p-3')} aria-label="Handling instructions">
      <div className="flex items-baseline gap-2">
        <h3 className="text-[12.5px] font-semibold">Handling instructions</h3>
        <span className="text-[11.5px] text-muted">
          {due.filter((d) => d.state === 'done').length} of {due.length} followed{open ? `, ${open} need${open === 1 ? 's' : ''} attention` : ''}
        </span>
        {st.hasSample && <span className="ml-auto text-[11px] text-muted">includes sample instructions</span>}
      </div>
      <ul className="mt-1.5 space-y-1 text-[12.5px]">
        {due.map((d) => {
          const sx = STATE[d.state];
          return (
            <li key={`${d.instruction.id}:${d.legSeq}`} data-testid="instruction-row">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={!!d.tick} disabled={!canWrite} onChange={(e) => void tick(d, e.target.checked)} aria-label={`Followed: ${d.instruction.text}`} />
                <span className="min-w-0 flex-1">
                  <span className={d.tick ? 'text-muted line-through' : ''}>{d.instruction.text}</span>
                  <span className="block text-[11.5px] text-muted">
                    {STEP_LABEL[d.step]}, {LOC[d.place]?.name ?? d.place}
                    {d.act ? `, happened ${day(d.act)}` : `, planned ${day(d.est ?? d.plannedAt)}`} · {SCOPE_LABEL[d.instruction.scope].toLowerCase()} instruction: {scopeText(d.instruction)}
                    {d.tick ? ` · ticked by ${k.nameOf(d.tick.by)}, ${day(d.tick.at)}` : ''}
                  </span>
                </span>
                <span className={cx('shrink-0 text-[11.5px]', sx.tone)}>{sx.label}</span>
              </label>
            </li>
          );
        })}
      </ul>
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
    </section>
  );
}

function Misses({ title, rows, label }: { title: string; rows: MissRow[]; label: string }) {
  return (
    <div>
      <div className="mb-1 text-[12px] font-medium">{title}</div>
      {!rows.length ? (
        <p className="text-[12px] text-muted">No steps with an instruction in force in the period.</p>
      ) : (
        <table className="w-full text-[12.5px]" aria-label={label}>
          <tbody>
            {rows.slice(0, 8).map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-1 pr-2">{r.label}</td>
                <td className="tnum py-1 text-right">{pct(r.rate)}</td>
                <td className="tnum py-1 pl-2 text-right text-muted">
                  {pct(r.lo)} to {pct(r.hi)}
                </td>
                <td className="tnum py-1 pl-2 text-right text-muted">
                  {r.missed} of {r.n}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Orders → Handling instructions: write them down, see where they apply, and count the misses. */
export function InstructionsView() {
  const k = useKernel();
  const ui = useUi();
  const now = k.now;
  const st = useMemo(() => projectInstructions(k.events), [k.events]);
  const all = useMemo(() => [...k.archived.values(), ...k.shipments.values()], [k.archived, k.shipments]);
  const from = now - 90 * D;
  const m = useMemo(() => missedInstructions(all, st, from, now, now), [all, st, from, now]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [form, setForm] = useState<{ scope: ScopeKind; value: string; to: string; step: InstructionStep; text: string }>({ scope: 'client', value: CLIENTS[0]?.id ?? '', to: '', step: 'DELIVERED', text: '' });
  const items = useMemo(() => [...new Set(all.flatMap((s) => (s.plan.lines ?? []).map((l) => l.sku)))].sort(), [all]);
  const [queue, setQueue] = useState<InstructionQueue>('all');
  const queueOptions: readonly QueueOption<InstructionQueue>[] = [
    ['client', 'Client', 'Queue: instructions for a client', filterInstructions(st.active, 'client').length],
    ['site', 'Site', 'Queue: instructions for a site', filterInstructions(st.active, 'site').length],
    ['lane', 'Lane', 'Queue: instructions for a lane', filterInstructions(st.active, 'lane').length],
    ['item', 'Item', 'Queue: instructions for an item', filterInstructions(st.active, 'item').length],
    ['all', 'All instructions', 'Queue: every instruction', st.active.length],
  ];
  const shownActive = queueShown(st.active, filterInstructions(st.active, queue), queueOptions.map((o) => o[3]));

  const run = async (f: () => Promise<void>, ok: string) => {
    try {
      await f();
      setMsg({ ok: true, t: ok });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };
  const save = () => {
    const value = form.scope === 'lane' ? `${form.value}|${form.to}` : form.value;
    const instruction: Instruction = { id: `HI${Date.now().toString(36).toUpperCase()}`, scope: form.scope, value, step: form.step, text: form.text.trim(), from: Date.now() };
    const errs = instructionErrors(instruction);
    if (errs.length) return setMsg({ ok: false, t: errs.join(' ') });
    return run(async () => {
      await k.record({ type: 'INSTRUCTION_SET', instruction }, 'hi', instruction.id);
      setForm({ ...form, text: '' });
    }, 'Instruction saved. It shows on shipments from now on; it does not reach the client or a carrier.');
  };
  const remove = (i: Instruction) => run(() => k.record({ type: 'INSTRUCTION_REMOVED', instructionId: i.id }, 'hi', `rm:${i.id}:${Date.now()}`), 'Instruction removed. Past steps keep it as it was.');
  const useSample = () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    return run(async () => {
      for (const [i, x] of sampleInstructions(all.filter((s) => s.plan.sim), now).entries()) await k.record(x.e, 'hi', `sample:${t}:${i}`);
    }, 'Sample instructions added, with ticks on the steps that have happened.');
  };
  const setScope = (scope: ScopeKind) => setForm({ ...form, scope, value: scope === 'client' ? (CLIENTS[0]?.id ?? '') : scope === 'item' ? (items[0] ?? '') : (LOCATIONS[0]?.id ?? ''), to: scope === 'lane' ? (LOCATIONS[1]?.id ?? '') : '' });

  return (
    <section className="scroll-y h-full" aria-label="Handling instructions desk">
      <PageHead
        title={st.active.length ? `${st.active.length} handling instruction${st.active.length === 1 ? '' : 's'} in force` : 'Handling instructions'}
        sub={
          <>
            <div>What a client, site, lane or item needs done at each step, ticked off as it happens.</div>
            {(st.hasSample || k.canSimulate) && <div className="text-small text-amber">{st.hasSample ? 'Includes sample instructions and ticks: practice data, not real.' : 'Sandbox: practice data only.'}</div>}
          </>
        }
      >
        {k.canSimulate && !st.hasSample && (
          <Btn onClick={useSample} disabled={!k.canWrite || !all.some((s) => s.plan.sim)}>
            Add sample instructions
          </Btn>
        )}
        {msg && (
          <span role="status" className={msg.ok ? 'text-muted' : 'text-red'}>
            {msg.t}
          </span>
        )}
      </PageHead>

      <div className="grid grid-cols-2 border-b border-line bg-panel md:grid-cols-3">
        {(
          [
            ['In force', String(st.active.length), `${new Set(st.active.map((i) => i.scope)).size} kinds of scope`],
            ['Missed, 90 days', pct(m.all.rate), m.all.n ? `${pct(m.all.lo)} to ${pct(m.all.hi)}; ${m.all.missed} of ${m.all.n} steps` : 'no steps with an instruction', 'instructionsMissed'],
            ['Shipments with a miss', String([...m.perShipment.values()].filter((v) => v > 0).length), `of ${m.perShipment.size} with an instruction in force`],
          ] as [string, string, string, string?][]
        ).map(([l, v, sub, def]) => (
          <Stat
            key={l}
            label={
              <>
                {l}
                {def && <DefOf id={def} />}
              </>
            }
            value={<span data-testid={`hi-${l}`}>{v}</span>}
            sub={sub}
          />
        ))}
      </div>

      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="bg-bg">
          {!st.active.length ? (
            <Empty title="No handling instructions yet">{k.canSimulate ? 'Add sample instructions to practise, or write one in the form.' : 'Write one in the form: a client, site, lane or item, the step it applies to, and what to do.'}</Empty>
          ) : (
            <>
            <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={st.active.length} shown={shownActive.length} groupLabel="Instruction scope queue" countTestId="instructions-queue-count" className="px-3 pt-2 sm:px-5" />
            {!shownActive.length && <p className="px-3 pt-2 text-[12.5px] text-muted sm:px-5">No instructions in this queue.</p>}
            <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]" aria-label="Instructions in force">
              <thead>
                <tr className="text-left text-[11.5px] text-muted">
                  <th className="px-3 py-1.5 first:pl-5">Instruction</th>
                  <th className="px-3 py-1.5 first:pl-5">Applies to</th>
                  <th className="px-3 py-1.5 first:pl-5">Step</th>
                  <th className="px-3 py-1.5 first:pl-5" />
                </tr>
              </thead>
              <tbody>
                {shownActive.map((i) => (
                  <tr key={i.id} className="border-t border-line">
                    <td className="px-3 py-1.5 first:pl-5">{i.text}</td>
                    <td className="px-3 py-1.5 first:pl-5">
                      <span className="text-muted">{SCOPE_LABEL[i.scope]}:</span> {scopeText(i)}
                    </td>
                    <td className="px-3 py-1.5 first:pl-5">{STEP_LABEL[i.step]}</td>
                    <td className="px-3 py-1.5 text-right">
                      <Btn onClick={() => remove(i)} disabled={!k.canWrite}>
                        Remove
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            </>
          )}
        </div>
        <form
          className="space-y-2 bg-bg p-4 text-[12.5px]"
          aria-label="New instruction"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2 className="text-section font-semibold">New instruction</h2>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Applies to" className={input} value={form.scope} onChange={(e) => setScope(e.target.value as ScopeKind)}>
              {(Object.keys(SCOPE_LABEL) as ScopeKind[]).map((x) => (
                <option key={x} value={x}>
                  {SCOPE_LABEL[x]}
                </option>
              ))}
            </select>
            {form.scope === 'client' && (
              <select aria-label="Client" className={cx(input, 'min-w-0 flex-1')} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>
                {CLIENTS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            {(form.scope === 'site' || form.scope === 'lane') && (
              <select aria-label={form.scope === 'lane' ? 'From' : 'Site'} className={cx(input, 'min-w-0 flex-1')} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })}>
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
            {form.scope === 'lane' && (
              <select aria-label="To" className={cx(input, 'min-w-0 flex-1')} value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })}>
                {LOCATIONS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
            {form.scope === 'item' && <input aria-label="Item code" list="hi-items" className={cx(input, 'min-w-0 flex-1')} value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder="SKU" />}
            <datalist id="hi-items">
              {items.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </div>
          <select aria-label="Step" className={cx(input, 'w-full')} value={form.step} onChange={(e) => setForm({ ...form, step: e.target.value as InstructionStep })}>
            {STEPS.map((x) => (
              <option key={x} value={x}>
                {STEP_LABEL[x]}
              </option>
            ))}
          </select>
          <textarea aria-label="Instruction" rows={2} maxLength={240} className="w-full rounded-[4px] border border-line bg-raise px-2 py-1 text-[16px] sm:text-[12.5px]" placeholder="For example: call the site 2 hours before arrival" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <Btn kind="solid" type="submit" disabled={!k.canWrite || !form.text.trim()}>
            Save instruction
          </Btn>
          <p className="text-[11.5px] text-muted">Shown on the shipment and beside an exception at that step, with a tick when followed. Nothing is sent to the client or a carrier.</p>
        </form>
      </div>

      <div className="grid gap-px border-t border-line bg-line lg:grid-cols-3">
        <div className="bg-bg p-4">
          <h2 className="mb-2 text-section font-semibold">
            Missed, last 90 days
            <DefOf id="instructionsMissed" />
          </h2>
          <Misses title="By instruction" rows={m.byInstruction} label="Missed by instruction" />
        </div>
        <div className="space-y-3 bg-bg p-4">
          <Misses title="By client" rows={m.byClient} label="Missed by client" />
          <Misses title="By step" rows={m.byStep} label="Missed by step" />
        </div>
        <div className="bg-bg p-4">
          <div className="mb-1 text-[12px] font-medium">Latest misses</div>
          {!m.missed.length ? (
            <p className="text-[12px] text-muted">None in the period.</p>
          ) : (
            <ul className="space-y-1 text-[12.5px]" aria-label="Latest misses">
              {m.missed.slice(0, 10).map((d) => (
                <li key={`${d.sid}:${d.instruction.id}:${d.legSeq}`}>
                  {k.shipments.has(d.sid) ? (
                    <button className="mono hover:underline" onClick={() => ui.select(d.sid)}>
                      {d.ref}
                    </button>
                  ) : (
                    <span className="mono">{d.ref}</span>
                  )}{' '}
                  <span className="text-muted">
                    {STEP_LABEL[d.step].toLowerCase()}, {day(d.act!)}: {d.instruction.text}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
