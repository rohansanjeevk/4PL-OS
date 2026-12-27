// The triage field (#1080): the open exceptions on one plane, time left across and the cost of one more day up, so what
// to work first is a place rather than a sort order. It shares the list's selection: a mark is the row, and picking
// several narrows the list to them. Acting uses the same per-exception commands as the list.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { ruleName } from '@/kernel/rules';
import type { ExceptionState } from '@/kernel/types';
import { layoutField, marksIn, nextMark, stakeOf, triageField, type FieldMark, type Placed } from '@/kernel/triagefield';
import { Btn, cx, Sev, SlaClock } from './bits';
import { markPath, type MarkShape } from './markshape';

const inr = (v: number) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(1)} crore` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const tickInr = (v: number) => (v >= 1e7 ? `₹${v / 1e7}cr` : v >= 1e5 ? `₹${v / 1e5}L` : v >= 1000 ? `₹${v / 1000}k` : `₹${v}`);
const tickH = (h: number) => (Math.abs(h) < 24 ? `${Math.abs(h)} h` : `${Math.abs(h) / 24} d`);
const R = 5;

export interface TriageFieldProps {
  rows: ExceptionState[];
  sel?: string;
  onSelect: (id: string) => void;
  /** a row of its table pressed */
  onRow: (id: string) => void;
  onOpen: (shipmentId: string) => void;
  picked: ReadonlySet<string>;
  onPick: (ids: ReadonlySet<string>) => void;
}

const toneOf = (m: FieldMark) => ({ critical: 'var(--red)', high: 'var(--red)', medium: 'var(--amber)', low: 'var(--muted)' })[m.x.severity];

/** High and critical are both red, and red and medium's amber look alike to some people, so each has a shape of its own (#1537). */
const SHAPE: Record<ExceptionState['severity'], MarkShape> = { critical: 'diamond', high: 'triangle', medium: 'circle', low: 'circle' };
/** The colours of the severity chips, with their shapes; filled until somebody has acknowledged it. */
function Glyph({ m, r = R }: { m: FieldMark; r?: number }) {
  const col = toneOf(m);
  const p = { fill: m.x.state === 'open' ? col : 'var(--bg)', stroke: col, strokeWidth: 1.75 };
  const shape = SHAPE[m.x.severity];
  if (shape === 'circle') return <circle data-shape={shape} r={r - 0.6} {...p} />;
  return <path data-shape={shape} d={markPath(shape, r - 0.6)} strokeLinejoin="round" {...p} />;
}

export function TriageField({ rows, sel, onSelect, onRow, onOpen, picked, onPick }: TriageFieldProps) {
  const k = useKernel();
  const minute = Math.floor(k.now / 60_000);
  const costOf = k.lateCost.of!;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const field = useMemo(() => triageField(rows, k.shipments, costOf, minute * 60_000), [rows, k.shipments, costOf, minute]);

  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [asTable, setAsTable] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setW(Math.round(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [asTable]);
  const narrow = w > 0 && w < 520;
  const h = narrow ? 210 : 250;
  const dims = useMemo(() => ({ w, h, l: narrow ? 42 : 58, r: 20, t: 12, b: 24 }), [w, h, narrow]);
  const lay = useMemo(() => (w > 100 ? layoutField(field.marks, dims, R) : null), [field.marks, dims, w]);
  const byId = useMemo(() => new Map(lay?.pts.map((p) => [p.m.x.id, p]) ?? []), [lay]);

  const [hover, setHover] = useState<string | null>(null);
  const [cause, setCause] = useState<string | null>(null);
  const [several, setSeveral] = useState(false); // on a touch screen there is no drag or shift key to pick with
  const [drag, setDrag] = useState<{ a: { x: number; y: number }; b: { x: number; y: number }; add: boolean } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const at = (e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const near = (p: { x: number; y: number }, reach: number): Placed | null => {
    let best: Placed | null = null,
      d = reach * reach;
    for (const q of lay?.pts ?? []) {
      const v = (q.px - p.x) ** 2 + (q.py - p.y) ** 2;
      if (v < d) ((d = v), (best = q));
    }
    return best;
  };
  const toggle = useCallback(
    (id: string) => {
      const n = new Set(picked);
      if (!n.delete(id)) n.add(id);
      onPick(n);
    },
    [picked, onPick],
  );

  const on = hover ? byId.get(hover) : sel ? byId.get(sel) : undefined;
  const lit = cause ?? (hover ? byId.get(hover)?.m.cause ?? null : null);
  const boxed = useMemo(() => (drag && lay ? new Set(marksIn(lay.pts, drag.a, drag.b)) : null), [drag, lay]);
  const dimmed = (p: Placed) => (boxed ? !boxed.has(p.m.x.id) && !(drag!.add && picked.has(p.m.x.id)) : lit ? p.m.cause !== lit : picked.size > 0 && !picked.has(p.m.x.id) && p.m.x.id !== hover);
  const tie = lit && lay ? lay.pts.filter((p) => p.m.cause === lit) : [];
  const hub = tie.length ? { x: tie.reduce((a, p) => a + p.px, 0) / tie.length, y: tie.reduce((a, p) => a + p.py, 0) / tie.length } : null;

  const chosen = useMemo(() => field.marks.filter((m) => picked.has(m.x.id)), [field.marks, picked]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!lay || e.metaKey || e.ctrlKey || e.altKey) return;
    const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowLeft'];
    if (dir) {
      const id = nextMark(lay.pts, sel ?? null, dir);
      if (id && e.shiftKey) onPick(new Set([...picked, ...(sel ? [sel] : []), id]));
      if (id) onSelect(id);
      setHover(null);
    } else if (e.key === ' ' && sel) toggle(sel);
    else if (e.key === 'Escape' && picked.size) onPick(new Set());
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <section aria-label="Triage field" className="shrink-0 border-b border-line bg-bg">
      <div className="flex items-center gap-x-4 px-5 pt-3 text-small text-muted">
        <h2 className="whitespace-nowrap text-section font-semibold text-ink">What to work first</h2>
        <span className="truncate max-sm:hidden">Left runs out first. Higher costs more to lose another day.</span>
        <span className="ml-auto flex items-center gap-1">
          {!asTable && (
            <button aria-pressed={several} onClick={() => setSeveral((v) => !v)} className={cx('h-7 rounded-control px-2 lg:hidden', several ? 'bg-ink text-bg' : 'text-ink hover:bg-hover')}>
              Pick several
            </button>
          )}
          <button aria-pressed={asTable} onClick={() => setAsTable((v) => !v)} className="h-7 rounded-control px-2 text-ink hover:bg-hover">
            <span className="max-sm:hidden">{asTable ? 'Show the field' : 'Show as a table'}</span>
            <span className="sm:hidden">{asTable ? 'Field' : 'Table'}</span>
          </button>
        </span>
      </div>

      {asTable ? (
        <FieldTable marks={field.marks} causes={field.causes} sel={sel} now={k.now} onSelect={onRow} picked={picked} toggle={toggle} />
      ) : (
        <div ref={box} className="mt-1">
          {lay && (
            <svg
              ref={svg}
              width={w}
              height={h}
              className={cx('block select-none', drag ? 'cursor-crosshair' : hover ? 'cursor-pointer' : 'cursor-crosshair')}
              tabIndex={0}
              role="group"
              aria-roledescription="chart"
              aria-label={`${field.marks.length} open exceptions by time left and the cost of one more day. Arrow keys move between them, Space picks, Escape clears.`}
              onKeyDown={onKey}
              onPointerDown={(e) => {
                if (e.button !== 0 || e.pointerType === 'touch') return;
                const p = at(e);
                if (near(p, 9)) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ a: p, b: p, add: e.shiftKey });
              }}
              onPointerMove={(e) => {
                const p = at(e);
                if (drag) setDrag({ ...drag, b: p });
                else if (e.pointerType !== 'touch') setHover(near(p, 11)?.m.x.id ?? null);
              }}
              onPointerUp={() => {
                if (!drag) return;
                const moved = Math.abs(drag.a.x - drag.b.x) + Math.abs(drag.a.y - drag.b.y) > 6;
                if (moved) onPick(new Set([...(drag.add ? picked : []), ...marksIn(lay.pts, drag.a, drag.b)]));
                else if (picked.size) onPick(new Set());
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
              onPointerLeave={() => setHover(null)}
              onClick={(e) => {
                const hit = near(at(e), 14);
                if (!hit) return;
                if (e.shiftKey || e.metaKey || e.ctrlKey || several) toggle(hit.m.x.id);
                onSelect(hit.m.x.id);
              }}
              onDoubleClick={(e) => {
                const hit = near(at(e), 11);
                if (hit) onOpen(hit.m.x.shipmentId);
              }}
            >
              {/* past the clock: a quiet ground, not an alarm */}
              {lay.nowX > dims.l && <rect x={dims.l} y={dims.t} width={lay.nowX - dims.l} height={h - dims.t - dims.b} fill="var(--redbg)" opacity={0.3} />}
              {lay.yTicks.map((t) => (
                <g key={t.inr}>
                  <line x1={dims.l} x2={w - dims.r} y1={t.py} y2={t.py} stroke="var(--grid)" />
                  <text x={dims.l - 8} y={t.py + 3.5} textAnchor="end" fontSize={11} fill="var(--muted)">
                    {tickInr(t.inr)}
                  </text>
                </g>
              ))}
              {lay.noneY != null && (
                <text x={dims.l - 8} y={lay.noneY + 3.5} textAnchor="end" fontSize={11} fill="var(--muted)">
                  none
                </text>
              )}
              <line x1={dims.l} x2={w - dims.r} y1={h - dims.b} y2={h - dims.b} stroke="var(--axis)" />
              {lay.xTicks.map((t) => (
                <text key={t.h} x={t.px} y={h - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {t.h < 0 ? `−${tickH(t.h)}` : tickH(t.h)}
                </text>
              ))}
              <line x1={lay.nowX} x2={lay.nowX} y1={dims.t} y2={h - dims.b} stroke="var(--ink)" strokeWidth={1.25} />
              <text x={lay.nowX} y={h - 8} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--ink)">
                now
              </text>
              {lay.nowX - dims.l > 90 && (
                <text x={lay.nowX - 7} y={dims.t + 11} textAnchor="end" fontSize={11} fill="var(--red)">
                  past its clock
                </text>
              )}
              {hub &&
                tie.map((p) => <line key={p.m.x.id} x1={hub.x} y1={hub.y} x2={p.px} y2={p.py} stroke="var(--axis)" strokeWidth={1.25} />)}
              {lay.pts.map((p) => {
                const id = p.m.x.id;
                return (
                  <g key={id} data-mark={id} data-severity={p.m.x.severity} style={{ transform: `translate(${p.px}px, ${p.py}px)`, transition: 'transform .35s cubic-bezier(.2,.7,.2,1), opacity .16s' }} opacity={dimmed(p) ? 0.2 : 1}>
                    <Glyph m={p.m} />
                  </g>
                );
              })}
              {on && (
                <g style={{ transform: `translate(${on.px}px, ${on.py}px)` }} pointerEvents="none">
                  <circle r={R + 5} fill="none" stroke="var(--ink)" strokeWidth={1.5} />
                </g>
              )}
              {drag && <rect x={Math.min(drag.a.x, drag.b.x)} y={Math.min(drag.a.y, drag.b.y)} width={Math.abs(drag.a.x - drag.b.x)} height={Math.abs(drag.a.y - drag.b.y)} fill="var(--ai)" fillOpacity={0.07} stroke="var(--ai)" strokeWidth={1} rx={2} />}
            </svg>
          )}
        </div>
      )}

      {!asTable && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-2 text-small text-muted">
          <Key />
          {field.causes.length > 0 && (
            <span className="flex flex-wrap items-center gap-1.5 whitespace-nowrap" role="group" aria-label="One cause, several exceptions">
              <span>One cause:</span>
              {field.causes.slice(0, 4).map((c) => {
                const all = c.ids.every((id) => picked.has(id));
                return (
                  <button
                    key={c.id}
                    aria-pressed={all}
                    title={`${c.title}: pick its ${c.ids.length} exceptions`}
                    onPointerEnter={() => setCause(c.id)}
                    onPointerLeave={() => setCause(null)}
                    onFocus={() => setCause(c.id)}
                    onBlur={() => setCause(null)}
                    onClick={() => {
                      const n = new Set(picked);
                      c.ids.forEach((id) => (all ? n.delete(id) : n.add(id)));
                      onPick(n);
                    }}
                    className={cx('flex h-6 max-w-[230px] items-center gap-1.5 rounded-label border px-2', all ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-ink hover:bg-hover')}
                  >
                    <span className="truncate">{c.title}</span>
                    <span className="tnum opacity-70">{c.ids.length}</span>
                  </button>
                );
              })}
              {field.causes.length > 4 && <span>and {field.causes.length - 4} more in the list</span>}
            </span>
          )}
        </div>
      )}
      {field.left > 0 && <p className="px-5 pb-2 text-small text-muted">The {field.marks.length} nearest their clock are drawn; {field.left.toLocaleString('en-IN')} with more time left are in the list.</p>}

      {chosen.length ? <Tray chosen={chosen} clear={() => onPick(new Set())} /> : !asTable && <Readout p={hover || narrow ? on?.m : undefined} causes={field.causes} onOpen={onOpen} now={k.now} />}
    </section>
  );
}

function Key() {
  const dot = (sev: ExceptionState['severity'], state: 'open' | 'acknowledged') => (
    <svg width={16} height={16} viewBox="-8 -8 16 16" aria-hidden="true">
      <Glyph m={{ x: { severity: sev, state } } as FieldMark} />
    </svg>
  );
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 whitespace-nowrap">
      <span className="flex items-center gap-1">{dot('critical', 'open')} Critical</span>
      <span className="flex items-center gap-1">{dot('high', 'open')} High</span>
      <span className="flex items-center gap-1">{dot('medium', 'open')} Medium</span>
      <span className="flex items-center gap-1">{dot('low', 'open')} Low</span>
      <span className="flex items-center gap-1">{dot('low', 'acknowledged')} Acknowledged</span>
    </span>
  );
}

const stakeText = (m: FieldMark) => (m.stake == null ? 'Delivered, nothing more to lose by the day' : `${inr(m.stake)} if it lands a day later${m.assumed ? ' (flat figure, assumed)' : ''}`);

/** One line on the mark under the pointer, or the selected one: a fixed place, so nothing covers the marks beside it. */
function Readout({ p, causes, onOpen, now }: { p?: FieldMark; causes: { id: string; title: string }[]; onOpen: (sid: string) => void; now: number }) {
  return (
    <div className="flex min-h-[44px] items-center gap-3 border-t border-line2 bg-panel px-5 py-1.5 text-small" data-testid="field-readout">
      {p ? (
        <>
          <span className="max-sm:hidden">
            <Sev s={p.x.severity} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">{p.x.title}</span>
            <span className="block truncate text-muted max-sm:line-clamp-2 max-sm:whitespace-normal" title={OTHER_DEFINITIONS.dayMore.definition}>
              {CLIENT[p.s.plan.clientId]?.short} · {stakeText(p)}
              {p.cause ? ` · ${causes.find((c) => c.id === p.cause)?.title}` : ''}
            </span>
          </span>
          <span className="whitespace-nowrap max-sm:hidden">
            <SlaClock x={p.x} now={now} />
          </span>
          <button className="mono whitespace-nowrap text-ai hover:underline" onClick={() => onOpen(p.s.id)}>
            {p.s.plan.ref}
          </button>
        </>
      ) : (
        <span className="text-muted">Click a mark to open it. Drag across several, or press a shared cause, to act on them together.</span>
      )}
    </div>
  );
}

/** Working a selection at once: each action is the existing command, once per exception. */
function Tray({ chosen, clear }: { chosen: FieldMark[]; clear: () => void }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const ids = chosen.map((m) => m.x.id).join();
  useEffect(() => setNote(''), [ids]);
  const st = useMemo(() => stakeOf(chosen), [chosen]);
  const unacked = chosen.filter((m) => m.x.state === 'open');
  const mine = chosen.filter((m) => m.x.assignee !== k.me);
  const run = async (xs: FieldMark[], f: (x: ExceptionState) => Promise<void>, said: string) => {
    setBusy(true);
    const r = await Promise.allSettled(xs.map((m) => f(m.x)));
    if (!alive.current) return;
    const bad = r.filter((v) => v.status === 'rejected').length;
    setNote(bad ? `${said} ${xs.length - bad}. ${bad} could not be saved.` : `${said} ${xs.length}.`);
    setBusy(false);
  };
  return (
    <div className="flex min-h-[44px] flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line2 bg-sel px-5 py-1.5 text-small" role="region" aria-label="Picked exceptions">
      <span className="min-w-0 flex-1 basis-[220px]">
        <span className="block text-body font-semibold">
          {chosen.length} picked, on {st.ships} shipment{st.ships === 1 ? '' : 's'}
        </span>
        <span className="block text-muted" title={OTHER_DEFINITIONS.dayMore.definition} aria-live="polite">
          {note || (st.inr ? `${inr(st.inr)} if each lands a day later (estimate${st.assumed ? ', flat figures assumed' : ''})` : 'Nothing more to lose by the day')}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        {unacked.length > 0 && (
          <Btn kind="solid" disabled={busy || !k.canWrite} onClick={() => run(unacked, (x) => k.ack(x.id, x.shipmentId), 'Acknowledged')}>
            Acknowledge {unacked.length}
          </Btn>
        )}
        {mine.length > 0 && (
          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => run(mine, (x) => k.assign(x.id, x.shipmentId, k.me), 'Assigned to you:')}>
            Assign {mine.length} to me
          </Btn>
        )}
        <Btn onClick={clear}>Clear</Btn>
      </span>
    </div>
  );
}

/** The same facts as the field, in rows. */
function FieldTable({ marks, causes, sel, now, onSelect, picked, toggle }: { marks: FieldMark[]; causes: { id: string; title: string }[]; sel?: string; now: number; onSelect: (id: string) => void; picked: ReadonlySet<string>; toggle: (id: string) => void }) {
  const title = new Map(causes.map((c) => [c.id, c.title]));
  return (
    <div className="mt-2 px-5 pb-3">
      <div className="scroll-y max-h-[260px] overflow-x-auto">
        <table className="w-full text-small" aria-label="Exceptions by time left and cost of one more day">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1">Pick</th>
              <th>Severity</th>
              <th>Exception</th>
              <th>Clock</th>
              <th className="text-right">One more day</th>
              <th>Cause shared</th>
            </tr>
          </thead>
          <tbody>
            {marks.map((m) => (
              <tr key={m.x.id} className={cx('border-t border-line2', m.x.id === sel && 'bg-sel')}>
                <td className="py-1">
                  <input type="checkbox" checked={picked.has(m.x.id)} onChange={() => toggle(m.x.id)} aria-label={`Pick ${m.s.plan.ref}: ${ruleName(m.x.rule)}`} />
                </td>
                <td>
                  <Sev s={m.x.severity} />
                </td>
                <td>
                  <button className="hover:underline" onClick={() => onSelect(m.x.id)}>
                    <span className="mono">{m.s.plan.ref}</span> {ruleName(m.x.rule)}
                  </button>
                </td>
                <td className="whitespace-nowrap">
                  <SlaClock x={m.x} now={now} />
                </td>
                <td className="tnum whitespace-nowrap text-right">
                  {m.stake == null ? 'none' : inr(m.stake)}
                  {m.stake != null && m.assumed ? ' *' : ''}
                </td>
                <td className="text-muted">{m.cause ? title.get(m.cause) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-small text-muted">
        {OTHER_DEFINITIONS.dayMore.definition} {marks.some((m) => m.stake != null && m.assumed) && '* Flat figure, assumed.'}
      </p>
    </div>
  );
}
