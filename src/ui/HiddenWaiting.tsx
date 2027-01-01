// On Home, what waits for a person in the apps the team's menu leaves out (#1406), so hiding an app never hides a
// decision. Loaded only when the menu hides something. What counts is kernel/menuwaits.ts.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { decisionsWaiting } from '@/kernel/exechome';
import { filterHiddenWaits, hiddenWaits, otherQueues, type HiddenWaitQueue } from '@/kernel/menuwaits';
import { APP_LABEL, type AppId, type NeedId } from '@/kernel/paths';
import { PROCESSES } from '@/kernel/processes';
import { processStatus } from '@/kernel/processstatus';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { openStageWith } from './openStage';
import { useUi } from './Shell';
import { useProcessFacts } from './useProcessFacts';

export default function HiddenWaiting({ hidden, counts, above }: { hidden: AppId[]; counts: Record<NeedId, number>; above: readonly NeedId[] }) {
  const k = useKernel();
  const ui = useUi();
  const facts = useProcessFacts();
  const stages = useMemo(() => decisionsWaiting(PROCESSES, new Map(PROCESSES.filter((d) => d.status === 'live').map((d) => [d.id, processStatus(d, facts)]))), [facts]);
  const other = useMemo(() => otherQueues({ now: k.now, events: k.events, shipments: k.list, notices: k.notices, clientInvoices: k.clientInvoices }), [k.now, k.events, k.list, k.notices, k.clientInvoices]);
  // what “What needs you now” already lists for this path is not said again
  const waits = hiddenWaits(hidden, counts, stages, other).filter((w) => !(above as readonly string[]).includes(w.key));
  const [queue, setQueue] = useState<HiddenWaitQueue>('all');
  const queueOptions: readonly QueueOption<HiddenWaitQueue>[] = [
    ['several', 'Several waiting', 'Queue: outside-menu queues with several waiting', filterHiddenWaits(waits, 'several').length],
    ['one', 'One waiting', 'Queue: outside-menu queues with one waiting', filterHiddenWaits(waits, 'one').length],
    ['all', 'All queues', 'Queue: every outside-menu queue', waits.length],
  ];
  const shown = queueShown(waits, filterHiddenWaits(waits, queue), queueOptions.map((o) => o[3]));
  if (!waits.length) return null;
  return (
    <section aria-label="Waiting in apps outside your menu" className="rounded-card border border-line bg-raise p-3">
      <h2 className="text-section font-semibold">Waiting in apps outside your menu</h2>
      <p className="text-small text-muted">Your team’s menu leaves these apps out, but work still arrives in them. Each line opens where it is decided.</p>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={waits.length} shown={shown.length} groupLabel="Outside-menu queue" className="mb-1.5 mt-2" />
      {!shown.length && <p className="mb-1.5 text-[12.5px] text-muted">No queues in this queue.</p>}
      <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
        {shown.map((w) => (
          <li key={w.key}>
            <button onClick={() => void openStageWith(ui.go, w.app, w.click, w.tab)} className="flex w-full items-center gap-3 rounded-control border border-line bg-panel px-3 py-2 text-left hover:border-ai">
              <span className="tnum min-w-[2.5ch] text-section font-semibold">{w.n}</span>
              <span className="text-body">
                {w.label}
                <span className="block text-small text-muted">Opens {APP_LABEL[w.app]}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
