// Processes in motion (#835): one process's stages as a live flow of dots, loaded only when a card's flow is opened.
// The dots are the hub's own live counts (kernel/processflow.ts shapes them; nothing is counted here): they pile up
// where work sits, overdue items glow red, items waiting on a person amber, and dots on the joins show which way work
// goes. Each stage is a button that opens where it is worked. The graphics engine (engine/engine.ts) picks how it is
// drawn and moves it (viz/particles.ts); every level, down to one still frame, stands behind the same counts in words,
// and the same facts are in a table for a keyboard or a screen reader.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProcessDef } from '@/kernel/processes';
import type { ProcessStatus } from '@/kernel/processstatus';
import { flowModel, particleField, type StageBox } from '@/kernel/processflow';
import type { Stage } from './engine/engine';
import { LEVEL_TEXT, REASON_TEXT, type Level, type Reason } from './engine/levels';
import { engine } from './engine/page';
import { particlePainter, tokenRgba, type ParticleView } from './viz/particles';
import { cx } from './bits';

export function ProcessFlow({ def, st, simulated, openStage }: { def: ProcessDef; st: ProcessStatus; simulated: boolean; openStage: (route: string, click?: string[], tab?: string) => void }) {
  const model = useMemo(() => flowModel(st), [st]);
  const host = useRef<HTMLDivElement>(null);
  const cols = useRef<(HTMLButtonElement | null)[]>([]);
  const stage = useRef<Stage<ParticleView> | null>(null);
  const [drawn, setDrawn] = useState<{ level: Level | null; why: Reason | null } | null>(null);
  const [table, setTable] = useState(false);

  // lay the particles out over the stage buttons: for a new painter, and when the card changes size or the counts change
  const place = (v: ParticleView) => {
    const el = host.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const boxes: StageBox[] = cols.current.slice(0, model.stages.length).map((c) => {
      const b = c?.getBoundingClientRect();
      if (!b) return { cx: 0, cy: 0, rx: 0, ry: 0 };
      const pileH = Math.max(30, b.height - 58);
      return { cx: b.left - r.left + b.width / 2, cy: b.top - r.top + 10 + pileH / 2, rx: Math.min(60, b.width * 0.36), ry: pileH * 0.42 };
    });
    v.resize(r.width, r.height, Math.min(2, window.devicePixelRatio || 1));
    v.colors([tokenRgba(el, '--q3', 0.9), tokenRgba(el, '--amber'), tokenRgba(el, '--red'), tokenRgba(el, '--faint', 0.6)]);
    v.set(particleField(model, boxes));
  };
  const placeNow = useRef(place);
  placeNow.current = place;

  // one stage on the page's engine for as long as the flow is open
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let gone = false;
    const again = () => {
      const v = stage.current?.painter();
      if (v) placeNow.current(v);
      stage.current?.redraw();
    };
    const ro = new ResizeObserver(again);
    void engine()
      .stage<ParticleView>({ host: el, make: (l) => particlePainter(el, l), ready: (v) => placeNow.current(v), onLevel: (level, why) => !gone && setDrawn({ level, why }) })
      .then((s) => {
        if (gone) return s.dispose();
        stage.current = s;
        ro.observe(el);
      });
    return () => {
      gone = true;
      ro.disconnect();
      stage.current?.dispose();
      stage.current = null;
    };
  }, []);

  useEffect(() => {
    const v = stage.current?.painter();
    if (v) placeNow.current(v);
    stage.current?.redraw();
  }, [model]);

  return (
    <div className="px-3 pb-2" role="group" aria-label={`Flow of ${def.title}`} data-testid="process-flow">
      <p className="sr-only">
        {model.summary}
      </p>
      {/* on a phone the stages keep a readable width and the flow scrolls sideways */}
      <div className="overflow-x-auto rounded-control border border-line bg-panel">
      <div ref={host} className="relative h-[168px] overflow-hidden" style={{ minWidth: model.stages.length * 104 }}>
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${model.stages.length}, minmax(0, 1fr))` }}>
          {model.stages.map((s, i) => {
            const sd = def.stages[i];
            return (
              <button
                key={s.id}
                ref={(b) => {
                  cols.current[i] = b;
                }}
                type="button"
                disabled={!!s.coming}
                onClick={() => sd && openStage(sd.route, sd.click, sd.tab)}
                title={sd?.what}
                aria-label={s.coming ? `${s.label}: coming, #${s.coming}` : `Open stage: ${s.label}, ${s.text}`}
                aria-current={s.current ? 'step' : undefined}
                data-testid={`flow-stage-${s.id}`}
                className={cx(
                  'relative flex min-w-0 flex-col justify-end border-r border-line2 px-1.5 pb-1.5 text-left last:border-r-0',
                  s.coming ? 'cursor-default text-muted' : 'hover:bg-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-ai',
                  s.current && 'shadow-[inset_0_-2px_0_var(--ai)]',
                )}
              >
                {s.current && <span className="absolute left-1.5 top-1 text-label font-medium text-ai">Now</span>}
                <span className="truncate text-small font-medium">
                  {s.label}
                  {s.done && <span className="text-ok"> ✓</span>}
                </span>
                <span className="tnum truncate text-label text-muted">{s.coming ? `Coming · #${s.coming}` : s.count != null ? `${s.count.toLocaleString('en-IN')} ${s.unit}` : s.done === false ? 'not done yet' : 'no count'}</span>
                <span className="tnum h-[15px] truncate text-label">
                  {s.overdue > 0 && <span className="text-red">{s.overdue} overdue </span>}
                  {s.waiting > 0 && <span className="text-amber">{s.waiting} waiting</span>}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted" data-testid="flow-legend">
        <Key token="--q3" label="item" />
        <Key token="--amber" label="waiting on a decision" />
        <Key token="--red" label="overdue" />
        <span>{model.legend} Dots on the joins show which way work goes, not how fast.</span>
        {simulated && <span className="text-amber">Simulated data.</span>}
        <span className="ml-auto" data-testid="flow-drawer">
          {!drawn ? 'Starting the drawing…' : !drawn.level ? 'The drawing could not start; the table has the same facts.' : `${LEVEL_TEXT[drawn.level]}${drawn.why ? ` (${REASON_TEXT[drawn.why]})` : ''}`}
        </span>
        <button type="button" aria-expanded={table} onClick={() => setTable(!table)} className="text-ai hover:underline">
          {table ? 'Hide the table' : 'Show as a table'}
        </button>
      </div>
      {table && (
        <table className="tnum mt-1 w-full text-small" aria-label={`Stages of ${def.title}, as a table`}>
          <thead className="text-left text-muted">
            <tr>
              <th className="font-medium">Stage</th>
              <th className="font-medium">In it now</th>
              <th className="font-medium">Overdue</th>
              <th className="font-medium">Waiting on a decision</th>
            </tr>
          </thead>
          <tbody>
            {model.stages.map((s) => (
              <tr key={s.id} className="border-t border-line2">
                <td>
                  {s.label}
                  {s.current ? ' (now)' : ''}
                </td>
                <td>{s.coming ? `coming, #${s.coming}` : s.count != null ? `${s.count.toLocaleString('en-IN')} ${s.unit}` : s.text}</td>
                <td>{s.coming ? '—' : s.overdue}</td>
                <td>{s.coming ? '—' : s.waiting}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Key({ token, label }: { token: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: `var(${token})`, boxShadow: `0 0 6px var(${token})` }} aria-hidden />
      {label}
    </span>
  );
}

export default ProcessFlow;
