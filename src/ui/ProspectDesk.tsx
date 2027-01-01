// What a prospect's own files can show, before a contract: the invoice audit (#486), which of their shipments came
// after the promised day, and the late warnings the app would have given on their past (#1405). Each keeps its files in the page only.
import { lazy, Suspense, useEffect, useState } from 'react';
import { cx, Waiting } from './bits';

const ProspectAudit = lazy(() => import('./ProspectAudit').then((m) => ({ default: m.ProspectAudit })));
const PastList = lazy(() => import('./PastList').then((m) => ({ default: m.PastList })));
const PastReplay = lazy(() => import('./PastReplay').then((m) => ({ default: m.PastReplay })));
type View = 'invoices' | 'list' | 'past';
// kept while the page is open, as the files are
let last: View = 'invoices';

/** `runSample`: the welcome's press for a finished invoice check (#1624), which opens on the invoices whatever was open before. */
export function ProspectDesk({ runSample }: { runSample?: number }) {
  const [view, setView] = useState<View>(runSample ? 'invoices' : last);
  useEffect(() => {
    if (runSample) setView((last = 'invoices'));
  }, [runSample]);
  return (
    <div className="flex h-full flex-col">
      <div role="group" aria-label="What to check" className="flex flex-wrap gap-1 border-b border-line bg-panel px-5 py-1.5">
        {([['invoices', 'Invoice check'], ['list', 'Late deliveries'], ['past', 'Late warnings on their past']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView((last = v))} className={cx('min-h-7 rounded-control px-2.5 text-body', view === v ? 'bg-sel font-medium text-ink' : 'text-muted hover:bg-hover hover:text-ink')}>
            {l}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<Waiting className="p-5">Loading…</Waiting>}>{view === 'invoices' ? <ProspectAudit runSample={runSample} /> : view === 'list' ? <PastList onUpdates={() => setView((last = 'past'))} /> : <PastReplay />}</Suspense>
      </div>
    </div>
  );
}
