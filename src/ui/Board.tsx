import { QueryPin } from './Workbench';
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useEvolution, type ViewSpec } from '@/kernel/evolution';
import type { ModuleDef } from '@/kernel/evolve';
import { getSample } from '@/kernel/ai';
import { moved, questionView, type Board as BoardT, type Pin } from '@/kernel/boards';
import { ViewRender } from './Evolution';
import { Btn, cx, Empty } from './bits';

/** Personal board: ask for a chart in plain words, pin it, arrange it, share it read-only. */
export function BoardView() {
  const k = useKernel();
  const ev = useEvolution();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ spec: ViewSpec; title: string; q: string; module?: ModuleDef } | null>(null);
  const [viewing, setViewing] = useState<string>(k.me);
  const mine: BoardT = k.boards.get(k.me) ?? { owner: k.me, pins: [], shared: false };
  const shared = [...k.boards.values()].filter((b) => b.owner !== k.me && b.shared && b.pins.length);
  const board = viewing === k.me ? mine : (k.boards.get(viewing) ?? mine);
  const own = board.owner === k.me;
  const byRules = () => {
    const v = questionView(q.trim(), k.list, k.exceptions, k.now);
    setDraft({ spec: v, title: v.title, q: q.trim() });
  };
  return (
    <div className="scroll-y h-full">
      <div className="space-y-2 border-b border-line bg-panel p-4">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 className="text-[14px] font-semibold">{own ? 'My board' : `${k.nameOf(board.owner)}'s board (read-only)`}</h2>
          <span className="text-[12px] text-muted">Charts you pin re-run on current data every time this board opens.{k.workspace === 'sandbox' ? ' Practice data.' : ''}</span>
          <span className="ml-auto flex items-center gap-2">
            {shared.length > 0 && (
              <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={viewing} onChange={(e) => setViewing(e.target.value)} aria-label="Board">
                <option value={k.me}>My board</option>
                {shared.map((b) => (
                  <option key={b.owner} value={b.owner}>
                    {k.nameOf(b.owner)}&apos;s board
                  </option>
                ))}
              </select>
            )}
            {own && k.canWrite && (
              <label className="flex items-center gap-1.5 text-[12.5px]">
                <input type="checkbox" checked={mine.shared} onChange={(e) => k.boardShare(e.target.checked)} /> Share with the team, read-only
              </label>
            )}
          </span>
        </div>
        {own && (
          <>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (q.trim()) byRules();
              }}
            >
              <input className="h-8 min-w-0 flex-1 rounded-[4px] border border-line bg-raise px-2.5 text-[16px] sm:text-[13px]" placeholder="e.g. late ocean shipments by carrier, or Kestrel deliveries by week" value={q} onChange={(e) => setQ(e.target.value)} maxLength={400} aria-label="Ask for a chart" />
              <Btn kind="line" type="submit" disabled={!q.trim() || !!busy}>
                Build from the question
              </Btn>
              <Btn
                kind="ai"
                disabled={!q.trim() || !!busy}
                onClick={async () => {
                  setBusy('Claude is writing the view…');
                  setErr(null);
                  try {
                    if (!(await getSample())) throw new Error('No AI in this environment, so the chart was built from the question instead.');
                    const d = await ev.draftView(q.trim());
                    setDraft({ spec: d.spec, title: d.module.title, q: q.trim(), module: d.module });
                  } catch (e) {
                    setErr((e as Error).message);
                    byRules();
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                Ask Claude to write it
              </Btn>
            </form>
            <p className="text-[11.5px] text-muted">Built from the question: the matching shipments counted by client, carrier, lane, status, mode, destination or week (say “by carrier”, “by week”…). Written by Claude: any chart, with its code run only in the sandbox.</p>
          </>
        )}
        {busy && <p className="text-[12.5px] text-ai">{busy}</p>}
        {err && <p className="text-[12.5px] text-amber">{err}</p>}
        {draft && (
          <div className="rounded-[5px] border border-line bg-bg p-3" aria-label="Chart preview">
            <ViewRender spec={draft.spec} />
            <div className="mt-2 flex items-center gap-2">
              <Btn
                kind="solid"
                disabled={!k.canWrite}
                onClick={async () => {
                  if (draft.module) await ev.proposeView(draft.module);
                  await k.boardPin(draft.title, draft.module ? { kind: 'module', moduleId: draft.module.id } : { kind: 'question', q: draft.q });
                  setDraft(null);
                  setQ('');
                }}
              >
                Pin to my board
              </Btn>
              <Btn onClick={() => setDraft(null)}>Discard</Btn>
              <span className="text-[11.5px] text-muted">{draft.module ? 'Written by Claude; runs in the sandbox.' : 'Built from the question by rule.'}</span>
            </div>
          </div>
        )}
      </div>
      {!board.pins.length ? (
        <Empty title="Nothing pinned yet">Ask for a chart above and pin it. It will be here, up to date, every time.</Empty>
      ) : (
        <div className="grid gap-px bg-line lg:grid-cols-2">
          {board.pins.map((p, i) => (
            <PinCard key={p.id} p={p} own={own} first={i === 0} last={i === board.pins.length - 1} order={board.pins.map((x) => x.id)} />
          ))}
          {board.pins.length % 2 === 1 && <div className="hidden bg-bg lg:block" />}
        </div>
      )}
    </div>
  );
}

function PinCard({ p, own, first, last, order }: { p: Pin; own: boolean; first: boolean; last: boolean; order: string[] }) {
  const k = useKernel();
  const ev = useEvolution();
  const [spec, setSpec] = useState<ViewSpec | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const tick = Math.floor(k.now / 300_000);
  const rule = useMemo(() => (p.source.kind === 'question' ? questionView(p.source.q, k.list, k.exceptions, k.now) : null), [p.source, k.list, k.exceptions, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (p.source.kind !== 'module') return;
    const m = k.evo.modules.get(p.source.moduleId);
    if (!m) return setErr('The code for this view is no longer in the log.');
    ev.runView(m.code).then(
      (s) => (setSpec(s), setErr(null)),
      (e) => setErr((e as Error).message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, k.shipments.size, k.exceptions.length, k.invoices.length, tick]);
  const shown = rule ?? spec;
  return (
    <div className="bg-bg p-4" aria-label={`Pinned: ${p.title}`}>
      <div className="mb-1 flex items-center gap-2 text-[11.5px] text-muted">
        <span className="min-w-0 flex-1 truncate">{p.source.kind === 'question' ? `“${p.source.q}” · by rule` : p.source.kind === 'query' ? 'Saved query · workbench' : 'Written by Claude · sandbox'}</span>
        {own && k.canWrite && (
          <span className="flex gap-1">
            <button className={cx('px-1 hover:text-ink', first && 'invisible')} onClick={() => k.boardOrder(moved(order, p.id, -1))} aria-label={`Move ${p.title} up`}>
              ↑
            </button>
            <button className={cx('px-1 hover:text-ink', last && 'invisible')} onClick={() => k.boardOrder(moved(order, p.id, 1))} aria-label={`Move ${p.title} down`}>
              ↓
            </button>
            <button className="px-1 text-ai underline" onClick={() => k.boardUnpin(p.id)}>
              Unpin
            </button>
          </span>
        )}
      </div>
      {p.source.kind === 'query' ? <QueryPin refId={p.source.ref} title={p.title} /> : err ? <div className="text-[12.5px] text-red">{err}</div> : shown ? <ViewRender spec={shown} /> : <div className="text-muted">Running…</div>}
    </div>
  );
}
