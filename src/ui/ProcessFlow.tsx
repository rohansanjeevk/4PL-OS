// Processes in motion (#835): one process's stages as a live flow of dots, loaded only when a card's flow is opened.
// The dots are the hub's own live counts (kernel/processflow.ts shapes them; nothing is counted here): they pile up
// where work sits, overdue items are red triangles, items waiting on a person amber circles, and dots on the joins show which way work
// goes. Each stage is a button that opens where it is worked. WebGPU, WebGL or 2D (viz/particles.ts); with reduced
// motion, one still frame; the same facts as a table for a keyboard or a screen reader.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProcessDef } from '@/kernel/processes';
import type { ProcessStatus } from '@/kernel/processstatus';
import { flowModel, particleField, type StageBox } from '@/kernel/processflow';
import { createParticleView, DRAWER_TEXT, preferredDrawer, reducedMotion, tokenRgba, type Drawer, type ParticleView } from './viz/particles';
import { cx } from './bits';
import { DOT_SHAPE, type MarkShape } from './markshape';

export function ProcessFlow({ def, st, simulated, openStage }: { def: ProcessDef; st: ProcessStatus; simulated: boolean; openStage: (route: string, click?: string[], tab?: string) => void }) {
  const model = useMemo(() => flowModel(st), [st]);
  const host = useRef<HTMLDivElement>(null);
  const cols = useRef<(HTMLButtonElement | null)[]>([]);
  const view = useRef<ParticleView | null>(null);
  const [drawer, setDrawer] = useState<Drawer | 'none' | null>(null);
  const [table, setTable] = useState(false);
  const still = useMemo(reducedMotion, []);

  // start the best drawer once; it keeps its canvas until the flow closes
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let gone = false;
    void createParticleView(el, preferredDrawer()).then((v) => {
      if (gone) return v?.dispose();
      view.current = v;
      setDrawer(v?.kind ?? 'none');
    });
    return () => {
      gone = true;
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  // lay the particles out over the stage buttons, and again when the card changes size or the counts change
  useEffect(() => {
    const el = host.current;
    const v = view.current;
    if (!el || !v) return;
    const layout = () => {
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
      v.draw(0);
    };
    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(el);
    return () => ro.disconnect();
  }, [model, drawer]);

  // move them while the flow is on screen, unless the person asked for less motion
  useEffect(() => {
    const el = host.current;
    if (!el || !view.current || still) return;
    let raf = 0;
    let shown = true;
    const t0 = performance.now();
    const tick = () => {
      raf = 0;
      if (!shown || !view.current) return;
      view.current.draw((performance.now() - t0) / 1000);
      raf = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => {
      shown = e.isIntersecting;
      if (shown && !raf) raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    raf = requestAnimationFrame(tick);
    return () => {
      io.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [drawer, still]);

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
        <Key token="--q3" label="item" shape="circle" />
        <Key token="--amber" label="waiting on a decision" shape="circle" />
        <Key token="--red" label="overdue" shape="triangle" />
        <span>{model.legend} Dots on the joins show which way work goes, not how fast.</span>
        {simulated && <span className="text-amber">Simulated data.</span>}
        <span className="ml-auto" data-testid="flow-drawer">
          {drawer === null ? 'Starting the drawing…' : drawer === 'none' ? 'The drawing could not start; the table has the same facts.' : `${DRAWER_TEXT[drawer]}${still ? ', still (reduced motion)' : ''}`}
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

function Key({ token, label, shape }: { token: string; label: string; shape: MarkShape }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span data-shape={shape} className={cx('inline-block h-2 w-2 rounded-full', DOT_SHAPE[shape])} style={{ background: `var(${token})`, boxShadow: `0 0 6px var(${token})` }} aria-hidden />
      {label}
    </span>
  );
}

export default ProcessFlow;
