import { useMemo, useState } from 'react';
import { revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { LOC, PARTY } from '@/kernel/ref';
import { CHARGE_LABEL, money, type ChargeCode } from '@/kernel/audit';
import { MEASURE, OTHER_DEFINITIONS, VERDICT_TEXT, buildRows, previous } from '@/kernel/metrics';
import { kpiTree, type KpiNode, type TreeVersion } from '@/kernel/kpitree';
import { spendLines } from '@/kernel/spend';
import { Chevron, cx, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { useUi } from './Shell';

const place = (id: string) => LOC[id]?.name ?? id;
const L = { carrier: (k: string) => PARTY[k]?.name ?? k, lane: (k: string) => k.split('>').map(place).join(' → ') };
const TONE: Record<string, string> = { better: 'text-ok', worse: 'text-red', changed: 'text-amber' };
const hours = (v: number) => (Math.abs(v) < 0.05 ? '0.0 h' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} h`);

function valueText(n: KpiNode): { main: string; range?: string } {
  if (n.measure === 'group') return { main: '' };
  if (n.measure === 'stage') return { main: n.cell.value == null ? 'not reported' : `${hours(n.cell.value)} over plan (median)` };
  if (n.measure === 'spend') return { main: money(n.cell.value ?? 0, 'INR') };
  const m = MEASURE[n.measure];
  if (n.cell.value == null) return { main: '—' };
  return { main: m.format(n.cell.value), range: n.cell.lo != null && n.cell.hi != null ? `${m.format(n.cell.lo)} to ${m.format(n.cell.hi)}` : undefined };
}

/** Analytics → KPI tree (#208): the top measures, broken down into what drives them. */
export function KpiTreeView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const ui = useUi();
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const now = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const before = useMemo(() => buildRows(previous(f), ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const spend = useMemo(() => spendLines(k.invoices, ships), [k.invoices, ships]);
  const [version, setVersion] = useState<TreeVersion>('internal');
  const tree = useMemo(() => kpiTree(now, before, version, L, version === 'internal' ? spend : [], { from: f.from, to: f.to }), [now, before, version, spend, f.from, f.to]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<string | null>(null);
  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const row = (n: KpiNode, depth: number): React.ReactNode => {
    const v = valueText(n);
    const isOpen = open.has(n.id);
    const label = n.measure === 'spend' ? (CHARGE_LABEL[n.label as ChargeCode] ?? n.label) : n.label;
    const leak = n.note?.startsWith('leak:') ? Number(n.note.slice(5)) : 0;
    return (
      <div key={n.id}>
        <div className={cx('tnum grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 border-b border-line2 py-1.5 md:grid-cols-[minmax(220px,1fr)_230px_170px_90px]', depth === 0 && 'font-semibold')} style={{ '--in': `${depth * 18 + 20}px` } as React.CSSProperties} data-node={n.id}>
          <div className="col-span-2 flex items-center md:col-span-1" style={{ paddingLeft: depth * 18 }}>
            {n.children.length ? (
              <button className="mr-1 w-4 text-muted hover:text-ink" aria-label={`${isOpen ? 'Close' : 'Open'} ${label}`} aria-expanded={isOpen} onClick={() => toggle(n.id)}>
                <Chevron open={isOpen} />
              </button>
            ) : (
              <span className="mr-1 w-4" />
            )}
            <span title={n.measure === 'stage' ? n.note : undefined}>{label}</span>
            {MEASURE[n.measure]?.internal && <span className="ml-2 text-[11px] font-normal text-muted">internal</span>}
            {MEASURE[n.measure]?.estimate && <span className="ml-2 text-[11px] font-normal text-muted">an estimate</span>}
          </div>
          {/* on a phone the value and the verdict sit under the name (#1025) */}
          <div className="col-span-2 pl-[var(--in)] md:col-span-1 md:pl-0 md:text-right">
            {v.main}
            {v.range && <span className="font-normal text-muted"> ({v.range})</span>}
            {leak > 0 && <div className="text-[11.5px] font-normal text-red">{money(leak, 'INR')} with no contract basis</div>}
          </div>
          <div className={cx('pl-[var(--in)] font-normal md:pl-0', TONE[n.verdict] ?? 'text-muted')}>{n.measure === 'group' ? '' : n.measure === 'stage' && n.delta != null && n.verdict !== 'few' ? `${VERDICT_TEXT[n.verdict]} (${hours(n.delta)})` : n.measure === 'spend' ? '' : VERDICT_TEXT[n.verdict]}</div>
          <div className="text-right font-normal">
            {n.sids.length > 0 && (
              <button className="text-ai hover:underline" onClick={() => setShown(shown === n.id ? null : n.id)}>
                {n.sids.length} shipments
              </button>
            )}
          </div>
        </div>
        {shown === n.id && (
          <div className="flex flex-wrap gap-1 border-b border-line2 py-2" style={{ paddingLeft: depth * 18 + 22 }} aria-label={`Shipments behind ${label}`}>
            {n.sids.slice(0, 40).map((sid) => (
              <button key={sid} className="mono rounded-[4px] border border-line px-1.5 py-0.5 text-[11.5px] hover:bg-hover" onClick={() => ui.select(sid)}>
                {ships.get(sid)?.plan.ref ?? sid}
              </button>
            ))}
            {n.sids.length > 40 && <span className="text-muted">and {n.sids.length - 40} more</span>}
          </div>
        )}
        {isOpen && n.children.map((c) => row(c, depth + 1))}
      </div>
    );
  };
  return (
    <div className="scroll-y h-full text-body" aria-label="KPI tree">
      <PageHead
        title={<>KPI tree <Def name={OTHER_DEFINITIONS.kpiTree.name} text={OTHER_DEFINITIONS.kpiTree.definition} /></>}
        sub={
          <>
            <Intro className="" more="Each line shows its value with its range, and whether it changed for real against the period before.">
              The top measures for the period, broken down into what drives them. Open a line to see what is under it, or its shipments.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-1">
        {(
          [
            ['internal', 'Internal'],
            ['client', 'Client-safe (no cost)'],
          ] as [TreeVersion, string][]
        ).map(([id, l]) => (
          <button key={id} className={cx('rounded-[4px] px-2 py-1', version === id ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setVersion(id)}>
            {l}
          </button>
        ))}
        <button className="ml-3 text-ai hover:underline" onClick={() => setOpen(new Set(tree.flatMap((n) => [n.id, ...n.children.map((c) => c.id)])))}>
          Open two levels
        </button>
        <button className="ml-3 text-ai hover:underline" onClick={() => setOpen(new Set())}>
          Close all
        </button>
      </div>
      <div className="scroll-x mt-3 max-w-[1100px] md:[&>*]:min-w-[760px]" role="tree" aria-label="KPI tree lines">
        <div className="hidden grid-cols-[minmax(220px,1fr)_230px_170px_90px] gap-3 border-b border-line pb-1 text-muted md:grid">
          <span>Measure</span>
          <span className="text-right">This period (range)</span>
          <span>Against the period before</span>
          <span />
        </div>
        {tree.map((n) => row(n, 0))}
      </div>
      </div>
    </div>
  );
}
