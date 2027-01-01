// Branches (#1380): a private copy of the operation to try things in. The top-bar control makes and opens branches;
// the bar shows on every screen while you are in one, in the branch's colour, and moves it on. Loaded on demand.
import { lazy, Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import * as clock from '@/kernel/clock';
import { aheadOf, filterBranches, listBranches, makeBranch, openBranch, removeBranch, runForward, type BranchInfo, type BranchQueue } from '@/kernel/branches';
import { useViewAt } from '@/kernel/timemachine';
import { cx, useDialog } from './bits';

const D = 864e5;
// compare and bring back (#1381), loaded when opened
const BranchCompare = lazy(async () => ({ default: (await import('./BranchCompare')).BranchCompare }));
const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const wsName = (b: BranchInfo) => (b.from === 'live' ? 'Live' : 'Sandbox');

/** The top-bar button and its panel: make a branch of this workspace, open one, or throw one away. A phone's top bar has
 *  no room for it outside a branch (the maps lose their height): branches are made on a wider screen, and inside one the
 *  branch bar shows on a phone too. */
export function BranchControl() {
  const k = useKernelData();
  const [open, setOpen] = useState(false);
  const [comparing, setComparing] = useState<BranchInfo | null>(null);
  return (
    <div className={cx('relative', !k.branch && !open && 'max-sm:hidden')}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cx('h-7 rounded-[4px] border px-2.5 text-[12.5px] font-medium', k.branch ? 'border-transparent text-white' : 'border-line hover:bg-hover')}
        style={k.branch ? { background: k.branch.colour } : undefined}
        title="A private copy of the operation to try things in. Nothing done in a branch reaches the workspace or anyone outside."
      >
        {k.branch ? `Branch: ${k.branch.name}` : 'Branches'}
      </button>
      {open && <BranchPanel onClose={() => setOpen(false)} onCompare={(b) => { setOpen(false); setComparing(b); }} />}
      {comparing &&
        createPortal(
          <Suspense fallback={null}>
            <BranchCompare branch={comparing} onClose={() => setComparing(null)} />
          </Suspense>,
          document.body,
        )}
    </div>
  );
}

function BranchPanel({ onClose, onCompare }: { onClose: () => void; onCompare: (b: BranchInfo) => void }) {
  const k = useKernelData();
  const at = useViewAt();
  const ref = useDialog<HTMLDivElement>(onClose);
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [list, setList] = useState(listBranches);
  const [queue, setQueue] = useState<BranchQueue>('all');
  const shown = filterBranches(list, queue);
  const make = () => {
    try {
      const b = makeBranch({ name, maker: k.me, from: k.workspace, leftAt: at ?? undefined });
      openBranch(b.id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <div ref={ref} role="dialog" aria-label="Branches" className="absolute right-0 top-8 z-50 w-[min(340px,calc(100vw-16px))] rounded-[6px] border border-line bg-panel p-3 text-[12.5px] shadow-lg">
      <div className="font-medium">Branches</div>
      <p className="mt-1 text-muted">
        A private copy of the operation, kept in this browser. Book, re-plan, approve or change a rate there and move it on to see where it leads. Nothing leaves a branch: no mail, links, webhooks or calls to Claude, and nothing is written back.
      </p>
      {k.branch ? (
        <button className="mt-2 h-7 rounded-[4px] border border-line px-2.5 hover:bg-hover" onClick={() => openBranch(null)}>
          Back to the {wsName(k.branch).toLowerCase()} workspace
        </button>
      ) : (
        <div className="mt-2">
          <label className="block">
            <span className="text-muted">
              New branch of the {k.workspace === 'live' ? 'live' : 'sandbox'} workspace as it stands {at !== null ? when(at) : 'now'}
            </span>
            <input
              aria-label="Branch name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && make()}
              placeholder="For example: Friday truck for Pune"
              className="mt-0.5 block h-7 w-full rounded-[4px] border border-line bg-raise px-1.5"
            />
          </label>
          {err && <p className="mt-1 text-red">{err}</p>}
          <button className="mt-1.5 h-7 rounded-[4px] bg-ink px-2.5 font-medium text-panel hover:opacity-90" onClick={make}>
            Make the branch and open it
          </button>
        </div>
      )}
      {list.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-line pt-2">
          {(
            [
              ['live', 'From Live'],
              ['sandbox', 'From Sandbox'],
              ['all', 'All branches'],
            ] as const
          ).map(([val, label]) => (
            <button key={val} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="branch-queue-count">
            {shown.length} of {list.length} shown
          </span>
        </div>
      )}
      {list.length > 0 && !shown.length && <p className="mt-2 text-muted">No branches in this queue.</p>}
      {shown.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="Branches in this browser">
          {shown.map((b) => (
            <li key={b.id} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: b.colour }} aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={`${wsName(b)} as it stood ${when(b.leftAt)}, made by ${k.nameOf(b.maker)}`}>
                {b.name} <span className="text-muted">· {wsName(b)}, {when(b.leftAt)}</span>
              </span>
              {k.branch?.id !== b.id && (
                <button className="underline" onClick={() => openBranch(b.id)}>
                  Open
                </button>
              )}
              {!k.branch && b.from === k.workspace && (
                <button className="underline" onClick={() => onCompare(b)}>
                  Compare
                </button>
              )}
              <button
                className="text-muted hover:text-red"
                onClick={() => {
                  removeBranch(b.id);
                  if (k.branch?.id === b.id) openBranch(null);
                  else setList(listBranches());
                }}
                aria-label={`Throw away ${b.name}`}
              >
                Throw away
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The bar on every screen while in a branch: whose copy of what, how far it has been moved on, and the way back. */
export function BranchBar() {
  const k = useKernelData();
  const actions = useKernelActions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const b = k.branch;
  if (!b) return null;
  const ahead = aheadOf(b.id);
  const forward = async (days: number) => {
    setBusy(true);
    setErr(null);
    try {
      runForward(days);
      // the simulator plays what happens by the branch's new time; a second pass picks up what the first set off
      for (let i = 0; i < 3; i++) {
        await actions.simTick();
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" aria-label="Working in a branch" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 text-[12.5px] text-white" style={{ background: b.colour }}>
      <span className="min-w-0 flex-1">
        <b>Branch: {b.name}</b>, a private copy of the {wsName(b).toLowerCase()} workspace as it stood {when(b.leftAt)}, made by {k.nameOf(b.maker)}. Nothing done here leaves this browser or reaches the workspace.
        {ahead > 0 && (
          <>
            {' '}Moved on {Math.round(ahead / D)} day{Math.round(ahead / D) === 1 ? '' : 's'}, to {when(clock.now())}
            {b.from === 'live'
              ? ': real shipments copied from live do not move by themselves (the simulator never runs on live data), so only clocks, arrival forecasts and what you do here change.'
              : `: what happens after ${when(clock.realTime())} is played by the simulator and is simulated.`}
          </>
        )}
        {err && <> {err}</>}
      </span>
      {[1, 7, 10].map((d) => (
        <button key={d} disabled={busy} className="shrink-0 underline disabled:opacity-60" onClick={() => void forward(d)}>
          Move on {d} day{d === 1 ? '' : 's'}
        </button>
      ))}
      <button className="shrink-0 rounded-[4px] bg-raise px-2 py-0.5 font-medium text-ink" onClick={() => openBranch(null)}>
        Back to {wsName(b)}
      </button>
    </div>
  );
}
