// Draws an app's screen (#1388) with the OS's own parts. The app only described it as data (kernel/apps/contract.ts), and
// everything here is inside a box that clips, so nothing an app returns can cover or pass for the rest of the page.
import { useState, type ReactNode } from 'react';
import { askOf, type Ask } from '@/kernel/apps/commands';
import type { AppButton, Block, Cell, Open, Propose, Screen, Tone } from '@/kernel/apps/contract';
import { useKernel } from '@/kernel/kernel';
import { Btn, cx, Stat, useDialog } from '../bits';
import { abs, day } from '../format';

const TONE: Record<Tone, string> = { red: 'text-red', amber: 'text-amber', ok: 'text-ok', muted: 'text-muted' };
const FILL: Record<Tone, string> = { red: 'var(--red)', amber: 'var(--amber)', ok: 'var(--ok)', muted: 'var(--axis)' };
const num = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 1 });
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

const cellText = (c: Cell) => ('text' in c ? c.text : 'at' in c ? (c.as === 'date' ? day(c.at) : c.as === 'time' ? clock.format(c.at) : abs(c.at)) : `${num(c.n)}${c.unit ? ` ${c.unit}` : ''}`);

export interface Handlers {
  open: (o: Open) => void;
  propose: (p: Propose) => void;
  setFilter: (id: string, value: string) => void;
  /** a preview draws its buttons but they do nothing */
  preview?: boolean;
}

function Opens({ to, h, children }: { to?: Open; h: Handlers; children: ReactNode }) {
  if (!to) return <>{children}</>;
  return (
    <button type="button" className="text-left font-medium hover:underline" onClick={() => h.open(to)}>
      {children}
    </button>
  );
}
const Go = ({ b, h }: { b: AppButton; h: Handlers }) => (
  <Btn kind="line" disabled={h.preview} title={h.preview ? 'Buttons work once the version is in use' : undefined} onClick={() => h.propose(b.propose)}>
    {b.label}
  </Btn>
);
const Head = ({ children }: { children: ReactNode }) => <h3 className="mb-1.5 text-section font-semibold">{children}</h3>;

function Part({ b, h }: { b: Block; h: Handlers }) {
  switch (b.kind) {
    case 'text':
      return <p className={cx('px-5 py-3 text-body', b.tone && TONE[b.tone])}>{b.text}</p>;
    case 'figures':
      return (
        <div className="stat-row border-y border-line2">
          {b.items.map((i, n) => (
            <Stat key={n} label={i.label} value={cellText(i.value)} sub={i.note} tone={i.value.tone === 'muted' ? undefined : i.value.tone} />
          ))}
        </div>
      );
    case 'table':
      return (
        <div className="px-5 py-3">
          {b.title && <Head>{b.title}</Head>}
          {!b.rows.length ? (
            <p className="text-body text-muted">{b.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-body">
                <thead>
                  <tr className="border-b border-line text-left text-small text-muted">
                    {b.columns.map((c, i) => (
                      <th key={i} className={cx('py-1.5 pr-3 font-medium', c.right && 'text-right')}>
                        {c.label}
                      </th>
                    ))}
                    {b.rows.some((r) => r.button) && (
                      <th className="py-1.5">
                        <span className="sr-only">Action</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, n) => {
                    // the record opens from the column that names it, the first one that is words
                    const name = r.open ? r.cells.findIndex((c) => 'text' in c && !!c.text) : -1;
                    return (
                      <tr key={n} className="border-b border-line2 last:border-b-0">
                        {r.cells.map((c, i) => (
                          <td key={i} className={cx('py-1.5 pr-3 align-top', (b.columns[i].right || 'n' in c || 'at' in c) && 'tnum', b.columns[i].right && 'text-right', c.tone && TONE[c.tone])}>
                            {i === name ? (
                              <Opens to={r.open} h={h}>
                                {cellText(c)}
                              </Opens>
                            ) : (
                              cellText(c)
                            )}
                          </td>
                        ))}
                        {b.rows.some((x) => x.button) && <td className="py-1 text-right align-top">{r.button && <Go b={r.button} h={h} />}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    case 'list':
      return (
        <div className="px-5 py-3">
          {b.title && <Head>{b.title}</Head>}
          {!b.items.length ? (
            <p className="text-body text-muted">{b.empty}</p>
          ) : (
            <ul className="text-body">
              {b.items.map((i, n) => (
                <li key={n} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line2 py-1.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className={cx(i.tone && TONE[i.tone])}>
                      <Opens to={i.open} h={h}>
                        {i.text}
                      </Opens>
                    </span>
                    {i.note && <span className="block text-small text-muted">{i.note}</span>}
                  </span>
                  {i.button && <Go b={i.button} h={h} />}
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    case 'bars': {
      const max = Math.max(1e-9, ...b.bars.map((x) => x.n));
      return (
        <div className="px-5 py-3">
          <Head>{b.title}</Head>
          {!b.bars.length && <p className="text-body text-muted">Nothing to compare.</p>}
          <ul className="max-w-[720px] space-y-1.5 text-body">
            {b.bars.map((x, n) => (
              <li key={n}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">{x.label}</span>
                  <span className="tnum shrink-0">
                    {num(x.n)}
                    {b.unit ? ` ${b.unit}` : ''}
                  </span>
                </span>
                <span aria-hidden="true" className="mt-0.5 block h-1.5 rounded-label" style={{ width: `${Math.max(0.5, (x.n / max) * 100)}%`, background: x.tone ? FILL[x.tone] : 'var(--s1)' }} />
              </li>
            ))}
          </ul>
        </div>
      );
    }
    case 'timeline':
      return <Timeline b={b} h={h} />;
    case 'filter':
      return (
        <label className="flex items-center gap-2 text-body">
          <span className="text-muted">{b.label}</span>
          <select className="h-8 max-w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" value={b.value} onChange={(e) => h.setFilter(b.id, e.target.value)}>
            {b.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    case 'button':
      return (
        <div className="px-5 py-3">
          <Go b={b} h={h} />
        </div>
      );
  }
}

/** Rows of times on one scale. Every mark is also written out, so it reads without seeing where it sits. */
function Timeline({ b, h }: { b: Extract<Block, { kind: 'timeline' }>; h: Handlers }) {
  const span = b.to - b.from;
  const short = span <= 36 * 3600e3;
  const at = (t: number) => `${((t - b.from) / span) * 100}%`;
  const step = short ? 6 * 3600e3 : Math.max(1, Math.ceil(span / 864e5 / 7)) * 864e5;
  const ticks: number[] = [];
  for (let t = b.from; t < b.to && ticks.length < 12; t += step) ticks.push(t);
  const say = (t: number) => (short ? clock.format(t) : day(t));
  return (
    <div className="px-5 py-3">
      <Head>{b.title}</Head>
      {!b.rows.length ? (
        <p className="text-body text-muted">{b.empty}</p>
      ) : (
        <div className="grid grid-cols-[minmax(0,130px)_minmax(0,1fr)] gap-x-3 text-small">
          <span />
          <div className="relative h-4 text-muted" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className="tnum absolute whitespace-nowrap pl-1" style={{ left: at(t) }}>
                {say(t)}
              </span>
            ))}
          </div>
          {b.rows.map((r, n) => (
            <div key={n} className="contents">
              <span className="truncate py-1">
                <Opens to={r.open} h={h}>
                  {r.label}
                </Opens>
              </span>
              <div className="relative border-l border-line2">
                {ticks.map((t) => (
                  <i key={t} aria-hidden="true" className="absolute inset-y-0 border-l border-line2" style={{ left: at(t) }} />
                ))}
                {r.points.map((p, i) => (
                  <i
                    key={i}
                    aria-hidden="true"
                    title={`${p.label}, ${abs(p.at)}${p.done ? ', done' : ''}`}
                    className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                    style={{ left: at(p.at), borderColor: p.tone ? FILL[p.tone] : 'var(--s1)', background: p.done ? (p.tone ? FILL[p.tone] : 'var(--s1)') : 'var(--raise)' }}
                  />
                ))}
                <span className="sr-only">{r.points.map((p) => `${p.label}, ${abs(p.at)}${p.done ? ', done' : ''}`).join('; ') || 'No time in this span'}</span>
              </div>
            </div>
          ))}
          <span />
          <p className="pt-1 text-muted">Filled: done. Ring: still to come.</p>
        </div>
      )}
    </div>
  );
}

/** Filters that follow each other share one line. */
function parts(blocks: Block[]): (Block | Block[])[] {
  const out: (Block | Block[])[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.kind !== 'filter') out.push(b);
    else if (Array.isArray(last)) last.push(b);
    else out.push([b]);
  }
  return out;
}

export function AppScreen({ screen, h }: { screen: Screen; h: Handlers }) {
  return (
    <div data-testid="app-screen" className="relative isolate overflow-hidden [contain:content] [overflow-wrap:anywhere]">
      {screen.cut.map((c) => (
        <p key={c} className="px-5 pt-3 text-small text-amber">
          {c}
        </p>
      ))}
      {parts(screen.blocks).map((p, n) =>
        Array.isArray(p) ? (
          <div key={n} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
            {p.map((b, i) => (
              <Part key={i} b={b} h={h} />
            ))}
          </div>
        ) : (
          <Part key={n} b={p} h={h} />
        ),
      )}
    </div>
  );
}

/** What a button proposed, in the host's words, for the person to confirm. Read from the log again when they do. */
export function Confirm({ p, app, onClose }: { p: Propose; app: string; onClose: (did: string | null) => void }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useDialog(() => !busy && onClose(null));
  const ask: Ask = askOf(p, k);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[14vh]" onClick={() => !busy && onClose(null)}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={ask.title} className="w-[min(480px,96vw)] rounded-card border border-line bg-raise p-4 shadow-float" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-section font-semibold">{ask.title}</h2>
        <p className="mt-1 text-body">{ask.about}</p>
        {ask.text && <blockquote className="mt-2 rounded-control border border-line bg-panel px-3 py-2 text-body [overflow-wrap:anywhere]">{ask.text}</blockquote>}
        <p className="mt-2 text-small text-muted">
          Proposed by the app “{app}”. {ask.no ? '' : ask.effect}
        </p>
        {ask.no && <p className="mt-2 text-body text-amber">{ask.no}</p>}
        {err && <p className="mt-2 text-body text-red">{err}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <Btn onClick={() => onClose(null)} disabled={busy}>
            {ask.no ? 'Close' : 'Cancel'}
          </Btn>
          {!ask.no && (
            <Btn
              kind="solid"
              busy={busy}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErr(null);
                try {
                  await askOf(p, k).run();
                  onClose(`Done: ${ask.title.toLowerCase()}.`);
                } catch (e) {
                  setErr((e as Error).message);
                  setBusy(false);
                }
              }}
            >
              {ask.yes}
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}
