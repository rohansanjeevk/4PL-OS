import { useEffect, useMemo, useRef, useState } from 'react';
import { TriageCard } from './Triage';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { Btn, cx, Empty, Sev, SlaClock } from './bits';
import { CLIENT, LOC } from '@/kernel/ref';
import { isBreached, RULES, DERIVED_RULES, ruleName } from '@/kernel/rules';
import { ExcActions } from './ExcActions';
import { Playbook } from './Playbook';
import { ShipmentInstructions } from './Instructions';
import { SavedViews } from './SavedViews';
import { Precedents } from './Precedents';
import { OpenClaim } from './Claims';
import { useState as useStateC } from 'react';
import type { ExceptionState as XS, ShipmentState as SS } from '@/kernel/types';
import { abs, rel, signedH } from './format';

type View = 'live' | 'mine' | 'breached' | 'unacked' | 'closed';

export function Exceptions() {
  const k = useKernel();
  const ui = useUi();
  const [view, setView] = useState<View>('live');
  const [rule, setRule] = useState('');
  const [resolveSig, setResolveSig] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const counts = useMemo(() => {
    const live = k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged');
    return {
      live: live.length,
      mine: live.filter((x) => x.assignee === k.me).length,
      breached: live.filter((x) => isBreached(x, k.now)).length,
      unacked: live.filter((x) => x.state === 'open').length,
      closed: k.exceptions.length - live.length,
    };
  }, [k.exceptions, k.me, k.now]);

  const rows = useMemo(
    () =>
      k.exceptions.filter((x) => {
        const live = x.state === 'open' || x.state === 'acknowledged';
        if (rule && x.rule !== rule) return false;
        if (view === 'live') return live;
        if (view === 'mine') return live && x.assignee === k.me;
        if (view === 'breached') return isBreached(x, k.now);
        if (view === 'unacked') return x.state === 'open';
        return !live;
      }),
    [k.exceptions, view, rule, k.me, k.now],
  );
  const selIdx = Math.max(0, rows.findIndex((x) => x.id === ui.excSel));
  const sel = rows[selIdx];

  useEffect(() => {
    if (rows.length && (!ui.excSel || !rows.some((x) => x.id === ui.excSel))) ui.setExcSel(rows[0].id);
  }, [rows, ui]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      if (!rows.length) return;
      if (e.key === 'j') ui.setExcSel(rows[Math.min(rows.length - 1, selIdx + 1)].id);
      else if (e.key === 'k') ui.setExcSel(rows[Math.max(0, selIdx - 1)].id);
      else if (e.key === 'Enter' && sel) ui.select(sel.shipmentId);
      else if (e.key === 'e' && sel?.state === 'open' && k.canWrite) k.ack(sel.id, sel.shipmentId);
      else if (e.key === 'm' && sel && k.canWrite && sel.state !== 'resolved' && sel.state !== 'cleared') k.assign(sel.id, sel.shipmentId, k.me);
      else if (e.key === 'r' && sel) setResolveSig((n) => n + 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, selIdx, sel, k, ui]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [ui.excSel]);

  const tabs: [View, string][] = [
    ['live', 'Open'],
    ['unacked', 'Not acknowledged'],
    ['breached', 'Past SLA'],
    ['mine', 'Mine'],
    ['closed', 'Resolved & cleared'],
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-panel px-3 py-2">
        {tabs.map(([v, l]) => (
          <button key={v} onClick={() => setView(v)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', view === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {l} <span className={cx('tnum', view === v ? 'opacity-70' : v === 'breached' && counts.breached ? 'font-semibold text-red' : 'text-muted')}>{counts[v]}</span>
          </button>
        ))}
        <span className="ml-auto">
          <SavedViews page="exceptions" current={{ view: view === 'live' ? undefined : view, rule: rule || undefined }} apply={(f) => (setView((f.view as View) ?? 'live'), setRule(f.rule ?? ''))} />
        </span>
        <select value={rule} onChange={(e) => setRule(e.target.value)} className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" aria-label="Rule">
          <option value="">All rules</option>
          {[...RULES, ...DERIVED_RULES].map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      {!rows.length ? (
        <Empty title={view === 'live' ? 'No open exceptions' : 'Nothing here'}>Exceptions are raised by rules as soon as a shipment's data crosses a threshold: late milestones, ETA drift, silent trucks, customs dwell, expiring e-way bills and missing PODs.</Empty>
      ) : (
        <div className={cx('grid min-h-0 flex-1', !ui.selected && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]')}>
          <ul ref={listRef} className="scroll-y min-h-0 border-r border-line" role="listbox" aria-label="Exceptions">
            {rows.map((x) => {
              const s = k.shipments.get(x.shipmentId)!;
              return (
                <li key={x.id} role="option" aria-selected={x.id === sel?.id}>
                  <button onClick={() => ui.setExcSel(x.id)} onDoubleClick={() => ui.select(x.shipmentId)} className={cx('grid w-full grid-cols-[62px_minmax(0,1fr)_auto] items-start gap-3 border-b border-line2 px-3 py-2 text-left', x.id === sel?.id ? 'bg-sel' : 'hover:bg-hover')}>
                    <Sev s={x.severity} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{x.title}</span>
                      <span className="block truncate text-[12px] text-muted">
                        <span className="mono">{s.plan.ref}</span> · {CLIENT[s.plan.clientId]?.short} · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
                        {x.assignee ? ` · ${k.nameOf(x.assignee)}` : ''}
                      </span>
                    </span>
                    <span className="whitespace-nowrap text-right text-[12px]">
                      <SlaClock x={x} now={k.now} />
                      <span className="block text-faint">opened {rel(x.openedAt, k.now)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {sel && !ui.selected && (
            <div className="scroll-y hidden min-h-0 bg-panel lg:block">
              <ExcPanel id={sel.id} resolveSig={resolveSig} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ExcPanel({ id, resolveSig }: { id: string; resolveSig: number }) {
  const k = useKernel();
  const ui = useUi();
  const x = k.exceptions.find((e) => e.id === id);
  if (!x) return null;
  const s = k.shipments.get(x.shipmentId)!;
  const rule = RULES.find((r) => r.id === x.rule);
  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="flex items-center gap-2">
          <Sev s={x.severity} />
          <span className="text-[12px] text-muted">
            {rule ? `${rule.name} · rule v${rule.version}` : ruleName(x.rule)}
          </span>
        </div>
        <h2 className="mt-1.5 text-[17px] font-semibold leading-snug">{x.title}</h2>
        <p className="mt-1 text-muted">{x.detail}</p>
      </div>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-1 text-[12.5px]">
        <dt className="text-muted">SLA</dt>
        <dd>
          <SlaClock x={x} now={k.now} />
        </dd>
        <dt className="text-muted">Opened</dt>
        <dd className="tnum">{abs(x.openedAt)}</dd>
        <dt className="text-muted">Acknowledge by</dt>
        <dd className="tnum">{abs(x.ackDueAt)} {x.clockSource && `· ${x.clockSource.ack}`}</dd>
        <dt className="text-muted">Resolve by</dt>
        <dd className="tnum">{abs(x.resolveDueAt)} {x.clockSource && `· ${x.clockSource.resolve}`}</dd>
        <dt className="text-muted">Client tier</dt>
        <dd className="capitalize">{CLIENT[s.plan.clientId]?.sla}</dd>
      </dl>
      <TriageCard x={x} />
      <ExcActions x={x} resolveSignal={resolveSig} />
      <ShipmentInstructions s={s} legSeq={x.legSeq} canWrite={k.canWrite} />
      <Playbook x={x} />
      <ClaimLink x={x} s={s} />
      <Precedents x={x} s={s} />
      <div className="rounded-[4px] border border-line bg-raise p-3">
        <div className="flex items-center justify-between">
          <span className="mono font-semibold">{s.plan.ref}</span>
          <Btn kind="line" onClick={() => ui.select(s.id)}>
            Open shipment ↵
          </Btn>
        </div>
        <div className="mt-1 text-[12.5px] text-muted">
          {CLIENT[s.plan.clientId]?.name} · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-[12.5px]">
          <div>
            <div className="text-[11px] text-muted">Status</div>
            {s.status}
          </div>
          <div>
            <div className="text-[11px] text-muted">Predicted</div>
            <span className="tnum">{abs(s.predictedEta)}</span>
          </div>
          <div>
            <div className="text-[11px] text-muted">Drift</div>
            <span className="tnum">{signedH(s.driftH)}</span>
          </div>
        </div>
      </div>
      <p className="text-[12px] text-faint">Keys: j/k move · e acknowledge · m assign to me · r resolve · Enter open shipment</p>
    </div>
  );
}

/** A claim against the carrier, opened from this exception; or the one already open. */
function ClaimLink({ x, s }: { x: XS; s: SS }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useStateC(false);
  const existing = k.claims.find((c) => c.exceptionId === x.id);
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
      {existing ? (
        <>
          <span>
            Claim {existing.id}: {existing.status.toLowerCase()}
          </span>
          <Btn onClick={() => ui.go('audit')}>Open the claims desk</Btn>
        </>
      ) : (
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setOpen(true)}>
          Open a claim against the carrier
        </Btn>
      )}
      {open && <OpenClaim s={s} x={x} onClose={() => setOpen(false)} />}
    </div>
  );
}
