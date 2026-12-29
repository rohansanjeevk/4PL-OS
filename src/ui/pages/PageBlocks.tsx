// Draws a page somebody asked for (#1411) from its filled blocks (kernel/pages/fill.ts). Every number here was worked out
// there. A button opens a screen where a person already decides; nothing on a page writes, approves or sends.
import { Fragment, lazy, Suspense, type ReactNode } from 'react';
import { DAY_MORE, rangeWords, type Filled, type FilledPage } from '@/kernel/pages/fill';
import { APP_LABEL, NEEDS } from '@/kernel/paths';
import { CLIENT, LOC } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { isLate } from '@/kernel/sla';
import { Btn, cx, Sev, SlaClock, Stat, Status, Waiting } from '../bits';
import { useWidth } from '../charts/parts';
import { RangeBar } from '../charts/Multiples';
import { Def } from '../Explore';
import { day, signedH } from '../format';

const PageMap = lazy(() => import('./PageMap').then((m) => ({ default: m.PageMap })));

type Of<K extends Filled['kind']> = Extract<Filled, { kind: K }>;
export interface PageHands {
  now: number;
  openExc: ReadonlySet<string>;
  act: (a: Of<'action'>) => void;
  need: (id: Of<'decisions'>['rows'][number]['id']) => void;
  shipment: (id: string) => void;
  exception: (id: string) => void;
  all: (b: Of<'shipments'>) => void;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const place = (id: string) => LOC[id]?.name ?? id;
const Head = ({ children, note }: { children: ReactNode; note?: ReactNode }) => (
  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
    <h3 className="text-section font-semibold">{children}</h3>
    {note && <span className="text-small text-muted">{note}</span>}
  </div>
);
const Link = ({ onClick, children, label }: { onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" onClick={onClick} aria-label={label} className="text-left font-medium hover:underline">
    {children}
  </button>
);

function Figures({ xs }: { xs: Of<'figure'>[] }) {
  return (
    <div className="stat-row border-y border-line" data-testid="page-figures">
      {xs.map((x) => (
        <Stat
          key={`${x.m.id}:${x.of ?? ''}`}
          label={
            <>
              {x.of && <span className="block font-medium text-ink">{x.of}</span>}
              {x.m.name}
              <Def name={x.m.name} text={x.m.definition} />
            </>
          }
          value={x.cell.value == null ? '—' : x.m.format(x.cell.value)}
          sub={
            <>
              <span className="block">{rangeWords(x.m, x.cell)}</span>
              <span className="block">{x.period}</span>
              {x.versus && <span className={cx('block font-medium', x.versus.tone === 'red' ? 'text-red' : x.versus.tone === 'ok' ? 'text-ok' : 'text-ink')}>{x.versus.text}</span>}
            </>
          }
        />
      ))}
    </div>
  );
}

/** Weeks or months: the figure as a line with its range behind it, and every value under the pointer or in the list. */
function Trend({ b }: { b: Of<'chart'> }) {
  const [box, w] = useWidth<HTMLDivElement>();
  const H = 180;
  const pad = { l: 52, r: 12, t: 10, b: 24 };
  const vs = b.bars.flatMap((x) => [x.cell.value!, x.cell.lo, x.cell.hi].filter((v): v is number => v != null && Number.isFinite(v)));
  const rate = b.m.kind === 'rate';
  const lo = rate ? 0 : Math.min(0, ...vs);
  const hi = rate ? 1 : Math.max(...vs, lo + 1e-9);
  const X = (i: number) => pad.l + (b.bars.length < 2 ? 0.5 : i / (b.bars.length - 1)) * (w - pad.l - pad.r);
  const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
  const ranged = b.bars.map((x, i) => ({ i, lo: x.cell.lo, hi: x.cell.hi })).filter((x): x is { i: number; lo: number; hi: number } => x.lo != null && x.hi != null && Number.isFinite(x.lo) && Number.isFinite(x.hi));
  const every = Math.max(1, Math.ceil(b.bars.length / Math.max(2, Math.floor((w - pad.l) / 78))));
  const short = (s: string) => s.replace(/^Week of /, '');
  return (
    <div ref={box}>
      {w > 0 && (
        <svg width={w} height={H} className="block" role="img" aria-label={`${b.m.name} by ${b.by.toLowerCase()}: ${b.bars.map((x) => `${x.label} ${b.m.format(x.cell.value!)}`).join('; ')}`}>
          {[lo, (lo + hi) / 2, hi].map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} stroke="var(--line2)" />
              <text x={pad.l - 8} y={Y(v) + 4} textAnchor="end" className="tnum fill-muted text-label">
                {b.m.format(v)}
              </text>
            </g>
          ))}
          {ranged.map((x) => (
            <line key={x.i} x1={X(x.i)} x2={X(x.i)} y1={Y(x.lo)} y2={Y(x.hi)} stroke="var(--s1)" strokeOpacity="0.28" strokeWidth="7" strokeLinecap="round" />
          ))}
          <path d={b.bars.map((x, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(x.cell.value!).toFixed(1)}`).join('')} fill="none" stroke="var(--s1)" strokeWidth="1.75" strokeLinejoin="round" />
          {b.bars.map((x, i) => (
            <circle key={x.key} cx={X(i)} cy={Y(x.cell.value!)} r="3.5" fill="var(--s1)" stroke="var(--bg)" strokeWidth="1.5">
              <title>{`${x.label}: ${b.m.format(x.cell.value!)}, ${rangeWords(b.m, x.cell)}`}</title>
            </circle>
          ))}
          {b.bars.map((x, i) =>
            i % every ? null : (
              <text key={x.key} x={X(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === b.bars.length - 1 ? 'end' : 'middle'} className="fill-muted text-label">
                {short(x.label)}
              </text>
            ),
          )}
        </svg>
      )}
    </div>
  );
}

function Chart({ b }: { b: Of<'chart'> }) {
  const max = Math.max(1e-9, ...b.bars.map((x) => Math.abs(x.cell.value!)));
  const rate = b.m.kind === 'rate';
  return (
    <section aria-label={`${b.m.name} by ${b.by.toLowerCase()}`}>
      <Head note={cx(b.period, b.ordered && b.bars.some((x) => x.cell.lo != null) && ' · the band is the likely range', rate && !b.ordered && ' · the line is the likely range, the tick is all together')}>
        {b.m.name} by {b.by.toLowerCase()}
      </Head>
      {!b.bars.length ? (
        <p className="text-body text-muted">Nothing delivered in this period has this figure, so there is nothing to compare.</p>
      ) : b.ordered ? (
        <Trend b={b} />
      ) : (
        <ul className="space-y-2 text-body">
          {b.bars.map((x) => (
            <li key={x.key}>
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{x.label}</span>
                <span className="tnum shrink-0">
                  <span className="font-medium">{b.m.format(x.cell.value!)}</span> <span className="text-small text-muted">{rangeWords(b.m, x.cell)}</span>
                </span>
              </span>
              {rate && x.cell.lo != null && x.cell.hi != null ? (
                <RangeBar lo={x.cell.lo} hi={x.cell.hi} v={x.cell.value!} all={b.all.value} dom={[0, 1]} />
              ) : (
                <span aria-hidden="true" className="mt-1 block h-1.5 rounded-label" style={{ width: `${Math.max(0.5, (Math.abs(x.cell.value!) / max) * 100)}%`, background: 'var(--s1)' }} />
              )}
            </li>
          ))}
        </ul>
      )}
      {b.left > 0 && <p className="mt-2 text-small text-muted">and {b.left} more. Analytics → Explorer shows them all.</p>}
    </section>
  );
}

const lateBy = (s: ShipmentState) => (s.actualDelivery != null ? (s.actualDelivery - s.plannedEta) / 36e5 : s.driftH);

function Shipments({ b, h }: { b: Of<'shipments'>; h: PageHands }) {
  const money = b.money && b.rows.some((r) => r.dayMore);
  const assumed = b.rows.some((r) => r.dayMore?.assumed);
  return (
    <section aria-label="Shipments">
      <Head note={b.words}>
        <span className="tnum">{b.total}</span> {b.total === 1 ? 'shipment' : 'shipments'}
      </Head>
      {!b.rows.length ? (
        <p className="text-body text-muted">No shipment matches.</p>
      ) : (
        <>
          {/* a phone gets a list: the table would scroll sideways and hide why each one is here */}
          <ul className="divide-y divide-line2 text-body sm:hidden">
            {b.rows.map(({ s, why, dayMore }) => (
              <li key={s.id} className="py-2">
                <span className="flex items-baseline justify-between gap-3">
                  <Link onClick={() => h.shipment(s.id)}>
                    <span className="mono">{s.plan.ref}</span>
                  </Link>
                  <span className={cx('tnum', isLate(s) && 'text-red')}>{signedH(lateBy(s))}</span>
                </span>
                <span className="block text-small text-muted">
                  {CLIENT[s.plan.clientId]?.short} · {place(s.plan.origin)} → {place(s.plan.destination)}
                </span>
                {why.length > 0 && <span className="block text-small text-muted">{why.join('; ')}</span>}
                {money && dayMore && <span className="tnum block text-small text-muted">One more day: {inr(dayMore.inr)}{dayMore.assumed && '*'}</span>}
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-body sm:table">
            <thead>
              <tr className="border-b border-line text-left text-small text-muted">
                <th className="py-1.5 pr-3 font-medium">Shipment</th>
                <th className="py-1.5 pr-3 font-medium">Route</th>
                <th className="py-1.5 pr-3 font-medium">Status</th>
                <th className="py-1.5 pr-3 font-medium">Why it is here</th>
                <th className="py-1.5 pr-3 text-right font-medium">Against plan</th>
                {money && (
                  <th className="py-1.5 text-right font-medium" title={DAY_MORE.definition}>
                    One more day, est.
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {b.rows.map(({ s, why, dayMore }) => (
                <tr key={s.id} className="border-b border-line2 align-top last:border-b-0">
                  <td className="py-1.5 pr-3">
                    <Link onClick={() => h.shipment(s.id)}>
                      <span className="mono whitespace-nowrap">{s.plan.ref}</span>
                    </Link>
                    <span className="block text-small text-muted">{CLIENT[s.plan.clientId]?.short}</span>
                  </td>
                  <td className="py-1.5 pr-3">
                    {place(s.plan.origin)} → {place(s.plan.destination)}
                  </td>
                  <td className="py-1.5 pr-3">
                    <Status s={s.actualDelivery ? 'Delivered' : s.status} />
                  </td>
                  <td className="py-1.5 pr-3 text-muted">{why.join('; ') || '—'}</td>
                  <td className={cx('tnum py-1.5 pr-3 text-right', isLate(s) && 'text-red')}>{signedH(lateBy(s))}</td>
                  {money && (
                    <td className="tnum py-1.5 text-right">
                      {dayMore ? inr(dayMore.inr) : '—'}
                      {dayMore?.assumed && '*'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted">
            {b.total > b.rows.length && (
              <Btn onClick={() => h.all(b)}>
                Show all {b.total} in Shipments
              </Btn>
            )}
            {money && <span>One more day: what a further day late would cost, an estimate.{assumed && ' * A flat figure, because no terms are entered for this client or site.'}</span>}
          </p>
        </>
      )}
    </section>
  );
}

function Exceptions({ b, h }: { b: Of<'exceptions'>; h: PageHands }) {
  return (
    <section aria-label="Open exceptions">
      <Head note={b.causes.length > 1 ? b.causes.slice(0, 3).map((c) => `${c.name} ${c.n}`).join(' · ') : undefined}>
        <span className="tnum">{b.total}</span> open {b.total === 1 ? 'exception' : 'exceptions'}
      </Head>
      {!b.rows.length ? (
        <p className="text-body text-muted">No exception is open here.</p>
      ) : (
        <ul className="divide-y divide-line2 text-body">
          {b.rows.map(({ x, s }) => (
            <li key={x.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5">
              <span className="w-[60px] shrink-0">
                <Sev s={x.severity} />
              </span>
              <span className="min-w-0 flex-1 basis-[200px]">
                <Link onClick={() => h.exception(x.id)}>{x.title}</Link>
                <span className="block text-small text-muted">
                  <span className="mono">{s?.plan.ref}</span>
                  {s && ` · ${CLIENT[s.plan.clientId]?.short} · ${place(s.plan.origin)} → ${place(s.plan.destination)}`}
                </span>
              </span>
              <span className="tnum shrink-0 text-small">
                <SlaClock x={x} now={h.now} />
              </span>
            </li>
          ))}
        </ul>
      )}
      {b.total > b.rows.length && <p className="mt-1.5 text-small text-muted">The {b.rows.length} with the least time left, of {b.total}.</p>}
    </section>
  );
}

function Timeline({ b, h }: { b: Of<'timeline'>; h: PageHands }) {
  const [box, w] = useWidth<HTMLDivElement>();
  const D = 864e5;
  const from = b.from - D * 0.6,
    to = b.to + D * 0.6;
  const at = (t: number) => ((t - from) / (to - from)) * 100;
  const days = (to - from) / D;
  const step = Math.max(1, Math.ceil(days / Math.max(3, Math.floor((w || 400) / 90))));
  const ticks: number[] = [];
  const first = new Date(from);
  first.setHours(0, 0, 0, 0);
  for (let t = first.getTime() + D; t < to; t += step * D) ticks.push(t);
  return (
    <section aria-label="Planned against expected delivery">
      <Head note="ring: planned · dot: expected or delivered">Delivery, planned and expected</Head>
      {!b.rows.length ? (
        <p className="text-body text-muted">No shipment matches.</p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 text-small">
          <span />
          <div ref={box} className="relative h-5 text-muted" aria-hidden="true">
            {ticks.filter((t) => at(t) > 3 && at(t) < 95).map((t) => (
              <span key={t} className="tnum absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${at(t)}%` }}>
                {day(t)}
              </span>
            ))}
          </div>
          <span />
          {b.rows.map((s) => {
            const end = s.actualDelivery ?? s.predictedEta;
            const late = isLate(s);
            const [a, z] = [Math.min(s.plannedEta, end), Math.max(s.plannedEta, end)];
            const c = late ? 'var(--red)' : 'var(--ink)';
            return (
              <Fragment key={s.id}>
                <span className="py-1">
                  <Link onClick={() => h.shipment(s.id)} label={`${s.plan.ref}: planned ${day(s.plannedEta)}, ${s.actualDelivery ? 'delivered' : 'expected'} ${day(end)}`}>
                    <span className="mono">{s.plan.ref}</span>
                  </Link>
                </span>
                <span className="relative" aria-hidden="true">
                  <i className="absolute inset-x-0 top-1/2 h-px bg-line2" />
                  <i className="absolute inset-y-0 w-px bg-ai/60" style={{ left: `${at(h.now)}%` }} />
                  <i className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ left: `${at(a)}%`, width: `${at(z) - at(a)}%`, background: c, opacity: 0.35 }} />
                  <i className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-bg" style={{ left: `${at(s.plannedEta)}%`, borderColor: 'var(--axis)' }} />
                  <i className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${at(end)}%`, background: c }} />
                </span>
                <span className={cx('tnum py-1 text-right', late ? 'text-red' : 'text-muted')}>{signedH(lateBy(s))}</span>
              </Fragment>
            );
          })}
        </div>
      )}
      {b.rows.length > 0 && (
        <p className="mt-1.5 text-small text-muted">
          The upright line is now.{b.total > b.rows.length && ` ${b.rows.length} of ${b.total} drawn.`}
        </p>
      )}
    </section>
  );
}

function Decisions({ b, h }: { b: Of<'decisions'>; h: PageHands }) {
  return (
    <section aria-label="Waiting for a decision">
      <Head>Waiting for a decision</Head>
      {b.rows.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {b.rows.map(({ id, n }) => (
            <li key={id}>
              <button type="button" onClick={() => h.need(id)} className="flex w-full items-baseline gap-3 rounded-card border border-line bg-raise px-3 py-2 text-left shadow-rest hover:shadow-lift">
                <span className={cx('tnum min-w-[2ch] text-page font-semibold', id === 'breached' && 'text-red')}>{n}</span>
                <span className="min-w-0 text-body">
                  {NEEDS[id].label}
                  <span className="block text-small text-muted">Opens {APP_LABEL[NEEDS[id].app]}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {b.clear.length > 0 && <p className={cx('text-small text-muted', b.rows.length > 0 && 'mt-2')}>Clear: {b.clear.map((n) => NEEDS[n].none.replace(/\.$/, '').toLowerCase()).join('; ')}.</p>}
    </section>
  );
}

const PICTURE = new Set<Filled['kind']>(['chart', 'timeline', 'map']);

export function PageBlocks({ page, h }: { page: FilledPage; h: PageHands }) {
  const head = page.blocks.find((b): b is Of<'headline'> => b.kind === 'headline');
  const acts = page.blocks.filter((b): b is Of<'action'> => b.kind === 'action');
  const rest = page.blocks.filter((b) => b.kind !== 'headline' && b.kind !== 'action');
  // figures sit in one row, and pictures that follow each other sit side by side where there is room
  const groups: Filled[][] = [];
  for (const b of rest) {
    const last = groups[groups.length - 1];
    if (last && ((b.kind === 'figure' && last[0].kind === 'figure') || (PICTURE.has(b.kind) && PICTURE.has(last[0].kind) && last.length < 2))) last.push(b);
    else groups.push([b]);
  }
  const one = (b: Filled) => {
    switch (b.kind) {
      case 'recorded':
        return <section><Head>{b.title} <Def name={b.title} text={b.definition} /></Head><p className="text-body">{b.text}</p><p className="text-small text-muted">{b.detail}</p></section>;
      case 'chart':
        return <Chart b={b} />;
      case 'timeline':
        return <Timeline b={b} h={h} />;
      case 'map':
        return (
          <section aria-label="Map">
            <Head>Where they are now</Head>
            <Suspense fallback={<Waiting>Drawing the map…</Waiting>}>
              <PageMap ships={b.ships} openExc={h.openExc} now={h.now} />
            </Suspense>
          </section>
        );
      case 'shipments':
        return <Shipments b={b} h={h} />;
      case 'exceptions':
        return <Exceptions b={b} h={h} />;
      case 'decisions':
        return <Decisions b={b} h={h} />;
      default:
        return null;
    }
  };
  return (
    <div data-testid="asked-page">
      {(head || acts.length > 0) && (
        <div className="px-5 pb-4">
          {head && (
            <>
              <p className="max-w-[62ch] text-page font-semibold" data-testid="page-headline">
                {head.text}
              </p>
              {head.more && <p className="mt-1 max-w-[80ch] text-body text-muted">{head.more}</p>}
            </>
          )}
          {acts.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Open to decide">
              {acts.map((a) => (
                <Btn key={a.open} kind="line" onClick={() => h.act(a)}>
                  {a.label}
                </Btn>
              ))}
            </div>
          )}
        </div>
      )}
      {groups.map((g, i) =>
        g[0].kind === 'figure' ? (
          <Figures key={i} xs={g as Of<'figure'>[]} />
        ) : (
          <div key={i} className={cx('gap-x-8 gap-y-6 border-b border-line px-5 py-4 last:border-b-0', g.length > 1 && 'grid lg:grid-cols-2')}>
            {g.map((b, j) => (
              <Fragment key={j}>{one(b)}</Fragment>
            ))}
          </div>
        ),
      )}
    </div>
  );
}
