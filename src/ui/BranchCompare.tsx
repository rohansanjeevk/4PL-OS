// Branches 2 (#1381): a branch beside things as they stand, what was decided in it, and bringing chosen decisions back
// as proposals a person approves. Opened from the Branches panel in the workspace the branch was made from.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import * as clock from '@/kernel/clock';
import { aheadOf, type BranchInfo } from '@/kernel/branches';
import { browserLayer, copyEvents } from '@/kernel/providers/branch';
import { branchDecisions, branchOwnEvents, bringBack, compareBranch, stillFits, type Decision, type Today } from '@/kernel/branchmerge';
import { buildRows } from '@/kernel/metrics';
import { project } from '@/kernel/projector';
import { deriveExceptions } from '@/kernel/rules';
import { projectOrders } from '@/kernel/orders';
import { allLanes } from '@/kernel/lanes';
import type { Cell } from '@/kernel/metrics';
import { cx, useDialog } from './bits';

const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const cell = (c: Cell, f: (v: number) => string) =>
  c.value == null ? 'No deliveries' : `${f(c.value)}${c.lo != null && c.hi != null ? ` (${f(c.lo)} to ${f(c.hi)})` : ''}, ${c.n} shipment${c.n === 1 ? '' : 's'}`;

export function BranchCompare({ branch: b, onClose }: { branch: BranchInfo; onClose: () => void }) {
  const k = useKernel();
  const ref = useDialog<HTMLDivElement>(onClose);
  const own = useMemo(() => branchOwnEvents(browserLayer(b.id).get()), [b.id]);
  const decisions = useMemo(() => branchDecisions(own, k.nameOf), [own, k.nameOf]);

  // the branch as it stands at its own time: the original as it stood when it left, plus everything done in it
  const cmp = useMemo(() => {
    const branchNow = clock.realTime() + aheadOf(b.id);
    const events = [...copyEvents(k.logNow().events, b), ...own].sort((x, y) => x.recordedAt - y.recordedAt);
    const ships = project(events, branchNow);
    const exc = deriveExceptions(ships, events, branchNow);
    const ord = projectOrders(events, ships, branchNow);
    const today = buildRows({ from: b.leftAt, to: k.now }, [...k.shipments.values(), ...k.archived.values()], k.exceptions, k.contractFor, k.orders, k.loads);
    const there = buildRows({ from: b.leftAt, to: branchNow }, ships.values(), exc, k.contractFor, ord.orders, ord.loads);
    return { branchNow, ...compareBranch(today, there) };
  }, [b, own, k]);

  const today: Today = useMemo(
    () => ({
      workspace: k.workspace,
      inBranch: !!k.branch,
      orders: k.orders,
      loads: k.loads,
      openExceptions: new Set(k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.id)),
      openShipments: new Set([...k.shipments.values()].filter((s) => !s.actualDelivery).map((s) => s.id)),
      lanes: new Set(allLanes().map((l) => l.id)),
    }),
    [k.workspace, k.branch, k.orders, k.loads, k.exceptions, k.shipments],
  );
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Map<string, { ok: boolean; text: string }>>(new Map());
  const [busy, setBusy] = useState(false);
  const target = useMemo(() => ({ ...b, movedOn: aheadOf(b.id) }), [b]);
  const why = (d: Decision) => stillFits(d, target, today);

  const bring = async () => {
    setBusy(true);
    const out = new Map(done);
    for (const d of decisions.filter((x) => picked.has(x.id))) {
      try {
        const made = await bringBack(d, target, today, { planLoad: k.planLoad, savePlan: k.savePlan }, k.me, clock.now());
        out.set(d.id, { ok: true, text: d.kind === 'plan' ? 'Waiting for approval in the ops room.' : `Planned as load ${k.loads.get(made)?.ref ?? made}, with no carrier yet: a person tenders and books it.` });
      } catch (e) {
        out.set(d.id, { ok: false, text: (e as Error).message });
      }
    }
    setDone(out);
    setPicked(new Set());
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-6" onClick={onClose}>
      <div ref={ref} role="dialog" aria-label="Compare and bring back" onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-[760px] max-w-full overflow-y-auto rounded-[6px] border border-line bg-panel p-4 text-[12.5px] shadow-lg">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full" style={{ background: b.colour }} aria-hidden />
          <h2 className="flex-1 text-[14px] font-semibold">Branch {b.name}, beside things as they stand</h2>
          <button className="text-muted hover:text-ink" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <p className="mt-1 text-muted">
          Made from the {b.from} workspace as it stood {when(b.leftAt)}. The branch stands at {when(cmp.branchNow)}
          {aheadOf(b.id) > 0 ? ', moved on by the simulator, so what happened after the real time is simulated' : ''}.
          {k.workspace === 'sandbox' ? ' Sandbox figures are simulated.' : ''}
        </p>

        <section aria-label="Compared" className="mt-3">
          <p className="font-medium" data-testid="compare-first">
            {cmp.first}
          </p>
          <table className="mt-1.5 w-full">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 font-normal">Shipments delivered since the branch left</th>
                <th className="py-1 font-normal">As things stand</th>
                <th className="py-1 font-normal">In the branch</th>
                <th className="py-1 font-normal">Difference</th>
              </tr>
            </thead>
            <tbody>
              {cmp.lines.map((l) => (
                <tr key={l.id} className="border-t border-line">
                  <td className="py-1">
                    {l.name}
                    {l.internal && <span className="ml-1 text-muted">(internal)</span>}
                    {l.estimate && <span className="ml-1 text-muted">(estimate)</span>}
                  </td>
                  <td className="py-1">{cell(l.today, l.format)}</td>
                  <td className="py-1">{cell(l.branch, l.format)}</td>
                  <td className="py-1 text-muted">{l.verdict}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section aria-label="Decided in the branch" className="mt-4">
          <h3 className="font-semibold">What was decided in the branch</h3>
          {!decisions.length && <p className="mt-1 text-muted">Nothing has been decided in this branch yet.</p>}
          <ul className="mt-1.5 space-y-1.5">
            {decisions.map((d) => {
              const no = why(d);
              const r = done.get(d.id);
              return (
                <li key={d.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Bring back: ${d.text}`}
                    disabled={!!no || !!r?.ok}
                    checked={picked.has(d.id)}
                    onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(d.id); else n.delete(d.id); return n; })}
                    className="mt-0.5"
                  />
                  <span className="min-w-0 flex-1">
                    {d.text} <span className="text-muted">· {d.by}, {when(d.at)}{d.simulated ? ' · simulated' : ''}</span>
                    {no && !r && <span className="block text-muted">{no}</span>}
                    {r && <span className={cx('block', r.ok ? 'text-ok' : 'text-red')}>{r.text}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-muted">Each decision comes back as a proposal, checked again against today's facts. Nothing is copied as done, and a person still approves it.</p>
          <button className="mt-2 h-7 rounded-[4px] bg-ink px-2.5 font-medium text-panel hover:opacity-90 disabled:opacity-50" disabled={busy || !picked.size} onClick={() => void bring()}>
            Bring back the chosen decisions
          </button>
        </section>
      </div>
    </div>
  );
}
