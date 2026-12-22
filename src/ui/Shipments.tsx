import { SavedViews } from './SavedViews';
import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { clientWord } from '@/kernel/teamkind';
import { useUi } from './Shell';
import { Btn, cx, ModeIcon, Sev, Status } from './bits';
import { CLIENTS, CLIENT, LOC, PARTY } from '@/kernel/ref';
import type { Mode, Severity, ShipmentState, ShipmentStatus } from '@/kernel/types';
import { abs, rel, signedH } from './format';
import { isLate } from '@/kernel/sla';

type SortKey = 'ref' | 'client' | 'status' | 'planned' | 'predicted' | 'drift' | 'updated';
const STATUSES: ShipmentStatus[] = ['Planned', 'At origin', 'In transit', 'At port', 'In customs', 'In warehouse', 'Out for delivery', 'Delivered'];
const sevRank: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export function Shipments() {
  const k = useKernel();
  const ui = useUi();
  const f = ui.shipFilter;
  const set = (patch: Partial<typeof f>) => ui.setShipFilter({ ...f, ...patch });
  // rendering thousands of rows at once is what made this screen slow at scale (#100, #675 slice 5):
  // draw 100, then more on request.
  const [limit, setLimit] = useState(100);
  // only typing is deferred: discrete filters (client/mode/status/risk, saved views, ids handed
  // over) apply at once, so the rows on screen always match the controls beside them — deferring
  // those left stale rows readable (and clickable-looking) after a click (#675, sensors.spec)
  const deferredQ = useDeferredValue(f.q ?? '');
  const effF = useMemo(
    () => ({ ...f, q: deferredQ || undefined }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f.client, f.mode, f.status, f.risk, f.ids, f.idsLabel, deferredQ],
  );
  const staleQ = (f.q ?? '') !== deferredQ;
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'predicted', dir: 1 });
  const [cursor, setCursor] = useState(0);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  const excBy = useMemo(() => {
    const m = new Map<string, Severity>();
    for (const x of k.exceptions) {
      if (x.state !== 'open' && x.state !== 'acknowledged') continue;
      const cur = m.get(x.shipmentId);
      if (!cur || sevRank[x.severity] < sevRank[cur]) m.set(x.shipmentId, x.severity);
    }
    return m;
  }, [k.exceptions]);

  const rows = useMemo(() => {
    const f = effF;
    const q = (f.q ?? '').trim().toLowerCase();
    const only = f.ids ? new Set(f.ids.split(',')) : null; // a set handed over from Analytics
    let r = k.list.filter((s) => {
      if (only && !only.has(s.id)) return false;
      if (f.client && s.plan.clientId !== f.client) return false;
      if (f.mode && !s.modes.includes(f.mode as Mode)) return false;
      if (f.status && s.status !== f.status) return false;
      if (f.risk === 'late' && !isLate(s)) return false;
      if (f.risk === 'exc' && !excBy.has(s.id)) return false;
      if (f.risk === 'active' && s.actualDelivery) return false;
      if (q) {
        const hay = [s.plan.ref, ...Object.values(s.plan.refs), CLIENT[s.plan.clientId]?.name, LOC[s.plan.origin]?.name, LOC[s.plan.destination]?.name, ...s.legs.map((l) => PARTY[l.partyId]?.name)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const val = (s: ShipmentState): number | string => {
      switch (sort.key) {
        case 'ref':
          return s.plan.ref;
        case 'client':
          return CLIENT[s.plan.clientId]?.short ?? '';
        case 'status':
          return STATUSES.indexOf(s.status);
        case 'planned':
          return s.plannedEta;
        case 'predicted':
          return s.predictedEta;
        case 'drift':
          return s.driftH;
        case 'updated':
          return s.lastEventAt;
      }
    };
    r = [...r].sort((a, b) => {
      // soonest-first ETA sorts: delivered shipments sink below active ones,
      // or the first drawn rows are all history (their ETAs are in the past)
      if (sort.dir === 1 && (sort.key === 'predicted' || sort.key === 'planned')) {
        const da = a.actualDelivery ? 1 : 0,
          db = b.actualDelivery ? 1 : 0;
        if (da !== db) return da - db;
      }
      const A = val(a),
        B = val(b);
      return (A < B ? -1 : A > B ? 1 : 0) * sort.dir;
    });
    return r;
  }, [k.list, effF, sort, excBy]);

  // the cap never hides the cursor or the selected shipment (as in Exceptions): a selection
  // made elsewhere, or j/k past the first 100, stays drawn
  const shown = Math.max(limit, cursor + 1, rows.findIndex((s) => s.id === ui.selected) + 1);
  const select = ui.select;
  const onRow = useCallback(
    (id: string, i: number) => {
      setCursor(i);
      select(id);
    },
    [select],
  );
  useEffect(() => setCursor((c) => Math.min(c, Math.max(0, rows.length - 1))), [rows.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      if (e.key === 'j') setCursor((c) => Math.min(rows.length - 1, c + 1));
      else if (e.key === 'k') setCursor((c) => Math.max(0, c - 1));
      else if (e.key === 'Enter' && rows[cursor]) select(rows[cursor].id);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rows, cursor, select]);
  useEffect(() => {
    bodyRef.current?.children[cursor]?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const th = (key: SortKey, label: string, cls = '') => (
    <th className={cx('sticky top-0 z-10 cursor-pointer select-none whitespace-nowrap border-b border-line bg-panel px-2 py-1.5 text-left text-[11.5px] font-medium text-muted hover:text-ink', cls)} onClick={() => startTransition(() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 })))} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      {label}
      {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
    </th>
  );
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <input
          value={f.q ?? ''}
          onChange={(e) => set({ q: e.target.value })}
          placeholder="Filter by ref, container, AWB, PO, carrier, place"
          className="h-7 w-[min(320px,100%)] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]"
          aria-label="Filter shipments"
        />
        <select className={sel} value={f.client ?? ''} onChange={(e) => set({ client: e.target.value || undefined })} aria-label="Client">
          <option value="">All {clientWord(k.teamKind, { plural: true })}</option>
          {CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.short}
            </option>
          ))}
        </select>
        <select className={sel} value={f.mode ?? ''} onChange={(e) => set({ mode: e.target.value || undefined })} aria-label="Mode">
          <option value="">All modes</option>
          {['ocean', 'air', 'road', 'warehouse'].map((m) => (
            <option key={m} value={m}>
              {m[0].toUpperCase() + m.slice(1)}
            </option>
          ))}
        </select>
        <select className={sel} value={f.status ?? ''} onChange={(e) => set({ status: e.target.value || undefined })} aria-label="Status">
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Risk">
          {[
            ['', 'All'],
            ['active', 'Active'],
            ['late', 'Late'],
            ['exc', 'With exceptions'],
          ].map(([v, l]) => (
            <button key={v} onClick={() => set({ risk: v || undefined })} className={cx('h-[26px] px-2 text-[12px]', (f.risk ?? '') === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
        {f.ids && (
          <span className="flex h-[26px] items-center gap-1.5 rounded-[4px] bg-aibg px-2 text-[12px] text-ai">
            {f.idsLabel ?? 'From Analytics'} · {f.ids.split(',').length}
            <button aria-label="Remove this filter" className="font-semibold hover:text-ink" onClick={() => set({ ids: undefined, idsLabel: undefined })}>
              ✕
            </button>
          </span>
        )}
        {Object.values(f).some(Boolean) && (
          <button className="text-[12px] text-muted hover:text-ink" onClick={() => ui.setShipFilter({})}>
            Clear
          </button>
        )}
        <SavedViews page="shipments" current={f} apply={(v) => ui.setShipFilter(v)} />
        <span className="tnum ml-auto text-[12px] text-muted">
          {rows.length} of {k.list.length}
        </span>
        <Btn kind="solid" disabled={!k.canWrite} onClick={ui.newShipment} title="Register a shipment that is already booked">
          New shipment
        </Btn>
      </div>
      <div className={cx("scroll-y scroll-x min-h-0 flex-1", staleQ && "pointer-events-none opacity-70")} aria-busy={staleQ}>
        <table className="w-full min-w-[980px] border-collapse">
          <thead>
            <tr>
              {th('ref', 'Shipment', 'pl-3')}
              {th('client', clientWord(k.teamKind, { capital: true }))}
              <th className="sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5 text-left text-[11.5px] font-medium text-muted">Route</th>
              {th('status', 'Status')}
              <th className="sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5 text-left text-[11.5px] font-medium text-muted">Current leg</th>
              {th('planned', 'Planned ETA')}
              {th('predicted', 'Predicted ETA')}
              {th('drift', 'Drift', 'text-right')}
              <th className="sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5 text-left text-[11.5px] font-medium text-muted">Risk</th>
              {th('updated', 'Last update', 'pr-3')}
            </tr>
          </thead>
          <tbody ref={bodyRef}>
            {rows.slice(0, shown).map((s, i) => (
              <ShipmentRow key={s.id} s={s} i={i} sev={excBy.get(s.id)} selected={ui.selected === s.id} cursor={i === cursor} now={k.now} onRow={onRow} />
            ))}
          </tbody>
          {rows.length > shown && (
            <tfoot>
              <tr>
                <td colSpan={20} className="px-3 py-2 text-[12.5px] text-muted">
                  Showing {shown.toLocaleString('en-IN')} of {rows.length.toLocaleString('en-IN')}.{' '}
                  <button className="text-ink underline" onClick={() => startTransition(() => setLimit((l) => l + 400))}>
                    Show {Math.min(400, rows.length - shown).toLocaleString('en-IN')} more
                  </button>{' '}
                  or narrow the filters.
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        {!rows.length && <div className="px-4 py-8 text-muted">No shipments match these filters.</div>}
      </div>
    </div>
  );
}

/** One shipment row. Memoised on the shipment object itself (stable between projection folds,
 *  #675) and the few primitives it shows, so moving the cursor or selecting a shipment redraws
 *  the rows that changed, not all of them. The clock still reaches it: "last update" keeps ticking. */
const ShipmentRow = memo(function ShipmentRow({
  s,
  i,
  sev,
  selected,
  cursor,
  now,
  onRow,
}: {
  s: ShipmentState;
  i: number;
  sev?: Severity;
  selected: boolean;
  cursor: boolean;
  now: number;
  onRow: (id: string, i: number) => void;
}) {
  const leg = s.legs.find((l) => l.seq === s.currentLeg)!;
  return (
    <tr
      onClick={() => onRow(s.id, i)}
      className={cx('h-7 cursor-pointer border-b border-line2', selected ? 'bg-sel' : cursor ? 'bg-hover' : 'hover:bg-hover')}
    >
      <td className="mono whitespace-nowrap px-2 pl-3">{s.plan.ref}</td>
      <td className="whitespace-nowrap px-2">{CLIENT[s.plan.clientId]?.short}</td>
      <td className="whitespace-nowrap px-2">
        <span className="inline-flex items-center gap-1">
          <span className="max-w-[110px] truncate">{LOC[s.plan.origin]?.name}</span>
          {s.legs.map((l) => (
            <ModeIcon key={l.seq} m={l.mode} className={l.seq === s.currentLeg && !s.actualDelivery ? 'text-ink' : 'text-faint'} />
          ))}
          <span className="max-w-[110px] truncate">{LOC[s.plan.destination]?.name}</span>
        </span>
      </td>
      <td className="px-2">
        <Status s={s.status} />
      </td>
      <td className="whitespace-nowrap px-2 text-muted">{PARTY[leg.partyId]?.name}</td>
      <td className="tnum whitespace-nowrap px-2 text-muted">{abs(s.plannedEta)}</td>
      <td className="tnum whitespace-nowrap px-2">{abs(s.predictedEta)}</td>
      <td className={cx('tnum whitespace-nowrap px-2 text-right font-medium', isLate(s) ? 'text-amber' : s.driftH < -1 ? 'text-ok' : 'text-muted')}>{signedH(s.driftH)}</td>
      <td className="px-2">{sev ? <Sev s={sev} /> : null}</td>
      <td className="tnum whitespace-nowrap px-2 pr-3 text-muted">{rel(s.lastEventAt, now)}</td>
    </tr>
  );
});
