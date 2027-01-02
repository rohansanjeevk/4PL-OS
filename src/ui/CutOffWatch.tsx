// Cut-off watch (#2354): ocean and air legs leaving soon, against the
// document, VGM and gate cut-offs a person recorded for them, soonest
// cut-off first, below the Shipments list. Starts collapsed behind a button,
// and its rows are a list, not a table, so the Shipments table stays the
// first table on the screen and current tests keep their targets. A person
// records a cut-off here; one is never assumed from the departure time, the
// mode, the place or a past leg, and a leg with none recorded is not
// checked, not safe. Advice only: nothing is filed, submitted, booked,
// rebooked or contacted.
import { useMemo, useState } from 'react';
import {
  CUT_OFF_KINDS,
  CUT_OFF_KIND_LABEL,
  cutOffErrors,
  cutOffWatch,
  type CutOffRow,
} from '@/kernel/cutoffwatch';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { CLIENT, LOC } from '@/kernel/ref';
import type { KernelEvent } from '@/kernel/types';
import { Btn, cx } from './bits';
import { Def } from './Explore';
import { abs } from './format';
import { useUi } from './Shell';

const input = 'h-7 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
const place = (id: string) => LOC[id]?.name ?? id;
const kindLabel = (kind: string) => CUT_OFF_KIND_LABEL[kind] ?? kind;
const span = (h: number) => {
  const v = Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)}d` : `${Math.round(Math.abs(h) * 10) / 10}h`;
  return h < 0 ? `${v} ago` : `${v} left`;
};

interface LegChoice {
  key: string;
  shipmentId: string;
  shipmentRef: string;
  legSeq: number;
  label: string;
  departureAt: number;
}

function Row({ r, onShip }: { r: CutOffRow; onShip: (id: string) => void }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line2 py-1.5 text-[12.5px]">
      <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShip(r.shipmentId)}>
        {r.shipmentRef}
      </button>
      <span>{CLIENT[r.clientId]?.name ?? r.clientId}</span>
      <span>
        {r.mode} · {place(r.from)} → {place(r.to)}
      </span>
      <span className="font-medium">{kindLabel(r.kind)}</span>
      <span className="tnum">
        Cut-off {abs(r.cutoffAt)} <span className={cx('font-medium', r.state === 'passed' ? 'text-red' : r.state === 'due soon' && 'text-amber')}>({span(r.hoursLeft)})</span>
      </span>
      <span className="tnum text-muted">
        Leaves {abs(r.departureAt)} ({r.departureBasis})
      </span>
      <span className={cx('font-medium', r.state === 'passed' ? 'text-red' : r.state === 'due soon' && 'text-amber')}>{r.state}</span>
    </li>
  );
}

export function CutOffWatchPanel() {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ leg: '', kind: 'document', at: '', note: '' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const watch = useMemo(() => cutOffWatch(k.shipments.values(), k.events as unknown as Iterable<{ type: string } & Record<string, unknown>>, k.now), [k.shipments, k.events, k.now]);
  // The legs a person can record a cut-off for: ocean and air legs that have
  // not left, soonest departure first. Recording one for a leg leaving beyond
  // the watch window is fine; it joins the watch when the leg comes into it.
  const legs = useMemo<LegChoice[]>(() => {
    const out: LegChoice[] = [];
    for (const s of k.shipments.values()) {
      if (s.actualDelivery != null) continue;
      for (const leg of s.legs) {
        if (leg.mode !== 'ocean' && leg.mode !== 'air') continue;
        if (leg.status === 'done') continue;
        const dep = leg.milestones.find((m) => m.code === 'DEPARTED') ?? leg.milestones[0];
        if (!dep || dep.act != null) continue;
        const departureAt = dep.est != null ? dep.est : dep.plannedAt;
        if (!Number.isFinite(departureAt) || departureAt < k.now - 24 * 3600_000) continue;
        out.push({
          key: `${s.id}|${leg.seq}`,
          shipmentId: s.id,
          shipmentRef: s.plan.ref,
          legSeq: leg.seq,
          label: `${s.plan.ref} · ${leg.mode} ${place(leg.from)} → ${place(leg.to)} · leaves ${abs(departureAt)} (${dep.est != null ? 'estimate' : 'plan'})`,
          departureAt,
        });
      }
    }
    return out.sort((a, b) => a.departureAt - b.departureAt || a.key.localeCompare(b.key)).slice(0, 100);
  }, [k.shipments, k.now]);
  const chosen = legs.find((l) => l.key === form.leg) ?? legs[0];
  const sim = k.workspace === 'sandbox';

  const record = async () => {
    if (!chosen) return setMsg({ ok: false, t: 'No ocean or air leg still to leave is on record to attach a cut-off to.' });
    const cutoffAt = form.at ? Date.parse(form.at) : NaN;
    const err = cutOffErrors(form.kind, cutoffAt);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    const note = form.note.trim();
    const t = Date.now();
    try {
      // The shipment is the event envelope, as slice 1 reads it; k.record
      // stamps its own area envelope and refuses a shipmentId payload, so
      // this writes the full event the way other shipment-scoped panels do.
      await k.writeRaw({
        id: `cutoff:${chosen.shipmentId}:${chosen.legSeq}:${form.kind}:${t}`,
        aggregateId: chosen.shipmentId,
        shipmentId: chosen.shipmentId,
        type: 'CUT_OFF_SET',
        legSeq: chosen.legSeq,
        kind: form.kind,
        cutoffAt,
        ...(note ? { note } : {}),
        occurredAt: t,
        recordedAt: t,
        source: 'manual',
        actor: k.me,
      } as unknown as KernelEvent);
    } catch (e) {
      return setMsg({ ok: false, t: e instanceof Error ? e.message : 'The cut-off could not be recorded.' });
    }
    setForm({ ...form, at: '', note: '' });
    setMsg({
      ok: true,
      t: `Recorded: ${kindLabel(form.kind).toLowerCase()} for ${chosen.shipmentRef} at ${abs(cutoffAt)}. The latest record for a leg and kind stands. Nothing is filed or contacted from here.`,
    });
  };

  return (
    <section className="border-t border-line bg-bg" aria-label="Cut-off watch">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5">
        <h2 className="text-[14px] font-semibold">
          Cut-off watch
          <Def name={OTHER_DEFINITIONS.cutOffWatch.name} text={OTHER_DEFINITIONS.cutOffWatch.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          {watch.rows.length
            ? `${watch.passed} passed, ${watch.dueSoon} due soon, ${watch.ok} with time in hand; ${watch.notChecked} leg${watch.notChecked === 1 ? '' : 's'} not checked.`
            : `No recorded cut-offs on ocean or air legs leaving within 14 days; ${watch.notChecked} leg${watch.notChecked === 1 ? '' : 's'} not checked, not safe.`}
          {sim && ' Sandbox figures are simulated.'}
        </span>
        <button type="button" className="text-[12.5px] font-medium text-accent hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide cut-off watch' : 'Show cut-off watch'}
        </button>
      </div>
      {open && (
        <div className="max-h-[45vh] overflow-y-auto px-5 pb-3">
          <p className="max-w-[1100px] text-[12.5px] text-muted">
            Recorded document, VGM, gate, customs and other cut-offs on ocean and air legs leaving within 14 days, soonest first. A cut-off exists only where a person recorded it — never assumed
            from the departure time, the mode, the place or a past leg — and a leg with none recorded is not checked, not safe. Under {watch.dueSoonH} hours is called due soon: that{' '}
            {watch.dueSoonH}-hour line is an assumption, not a carrier rule. A passed cut-off is missed as the records stand; whether the carrier will still accept the filing or the box is not in
            the log. Advice only: nothing is filed, submitted, booked, rebooked or contacted; whether to file, gate in or roll to a later sailing or flight is a person’s decision.
            {watch.unreadable > 0 && ` ${watch.unreadable} recorded cut-off${watch.unreadable === 1 ? '' : 's'} cannot be read and ${watch.unreadable === 1 ? 'is' : 'are'} counted apart.`}
          </p>
          {watch.rows.length > 0 ? (
            <>
              <ul className="max-w-[1100px]">
                {watch.rows.slice(0, 6).map((r) => (
                  <Row key={r.key} r={r} onShip={(id) => ui.select(id)} />
                ))}
              </ul>
              {watch.rows.length > 6 && <p className="mt-1 text-[12px] text-muted">Soonest 6 of {watch.rows.length} recorded cut-offs shown.</p>}
            </>
          ) : (
            <p className="mt-1 text-[12.5px] text-muted">Record the first cut-off below and it will be watched here.</p>
          )}

          <h3 className="mt-4 text-[13px] font-semibold">Record a cut-off</h3>
          <p className="mt-0.5 max-w-[1100px] text-[12.5px] text-muted">
            Record the time the carrier stated, for the leg it belongs to. The soonest 100 ocean and air legs still to leave are offered; a cut-off recorded for a leg leaving beyond 14 days joins
            the watch when the leg comes into the window.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <select
              className={cx(input, 'max-w-[min(520px,100%)]')}
              value={chosen?.key ?? ''}
              onChange={(e) => setForm({ ...form, leg: e.target.value })}
              aria-label="Cut-off shipment and leg"
              disabled={!legs.length}
            >
              {legs.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label}
                </option>
              ))}
            </select>
            <select className={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="Cut-off kind">
              {CUT_OFF_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {CUT_OFF_KIND_LABEL[kind]}
                </option>
              ))}
            </select>
            <input
              className={input}
              type="datetime-local"
              value={form.at}
              onChange={(e) => setForm({ ...form, at: e.target.value })}
              aria-label="Cut-off time"
            />
            <input
              className={cx(input, 'w-[200px]')}
              placeholder="Note (optional)"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              aria-label="Cut-off note"
            />
            <Btn kind="line" disabled={!k.canWrite || !legs.length} onClick={record}>
              Record cut-off
            </Btn>
          </div>
          {!legs.length && <p className="mt-1 text-[12.5px] text-muted">No ocean or air leg still to leave is on record.</p>}
          {msg && <div className={cx('mt-2 text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
        </div>
      )}
    </section>
  );
}
