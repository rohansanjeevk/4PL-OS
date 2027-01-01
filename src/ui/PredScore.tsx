import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { ETA_MISS, MIN_N, SAID_DEFINITIONS, type HeldUp } from '@/kernel/metrics';
import { KIND_LABEL, NOT_SCORED, filterScoreRows, oneLog, scoreClaims, scorecard, type RowScore, type ScoreQueue, type State, type Week } from '@/kernel/predscore';
import { Btn, Chevron, cx, Intro } from './bits';

const GRID = 'grid grid-cols-[minmax(0,1fr)_124px] gap-x-3 sm:grid-cols-[minmax(0,1fr)_250px] md:grid-cols-[minmax(0,1fr)_230px_110px_140px] lg:grid-cols-[minmax(0,1fr)_250px_120px_150px_190px]';
const WEEK = 7 * 864e5;
const WEEKS = 12;
const LATEST = 8;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
const STATE: Record<State, { word: string; tone: string }> = {
  right: { word: 'Right', tone: 'text-ok' },
  wrong: { word: 'Wrong', tone: 'text-red' },
  open: { word: 'Too early', tone: 'text-muted' },
  unknown: { word: 'Not known', tone: 'text-muted' },
  refused: { word: 'Refused', tone: 'text-ink' },
  apart: { word: 'Not counted', tone: 'text-faint' },
};
const COLOUR = { right: 'var(--s1)', wrong: 'var(--s2)', notKnown: 'var(--muted)' };

/** A share with its range on a line from 0 to 100%, and a mark at the share a stated range claims to hold. */
function Strip({ s, claims }: { s: HeldUp; claims?: number }) {
  if (s.value == null) return null;
  return (
    <span className="relative inline-block h-3 w-full min-w-[96px]" aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-px bg-[var(--grid)]" />
      <span className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--s1)] opacity-40" style={{ left: pct(s.lo!), width: pct(s.hi! - s.lo!) }} />
      {claims != null && <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: pct(claims) }} />}
      <span className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--bg)] bg-[var(--s1)]" style={{ left: pct(s.value) }} />
    </span>
  );
}
const rate = (s: HeldUp) => (s.value != null ? pct(s.value) : s.n ? `${s.k} of ${s.n}` : '—');
const under = (s: HeldUp, claims?: number) => (s.value != null ? `${pct(s.lo!)} to ${pct(s.hi!)}, ${s.k} of ${s.n}${claims != null ? `; claims ${pct(claims)}` : ''}` : s.n ? 'too few for a rate' : 'no known outcome yet');
const off = (r: RowScore) => (r.miss?.value != null ? ETA_MISS.format(r.miss.value) : r.back != null ? `${pct(r.back)} back` : '—');
const offUnder = (r: RowScore) => (r.miss?.value != null ? (r.miss.lo != null ? `${ETA_MISS.format(r.miss.lo)} to ${ETA_MISS.format(r.miss.hi!)}` : 'too few for a range') : r.back != null ? 'of what was asked' : '');

/** What the app said against what happened, from the event log alone (#1404). */
export function PredScore({ f }: { f: Filter }) {
  const k = useKernel();
  // outcomes settle a week after plan, so the clock matters only by the hour
  const slot = Math.floor(k.now / 3600_000);
  const claims = useMemo(() => scoreClaims(oneLog(k.events, k.archived.values(), k.workspace), k.workspace, k.now), [k.events, k.archived, k.workspace, slot]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => scorecard(claims, f), [claims, f.from, f.to, f.client, f.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<string | null>(null);
  const [gaps, setGaps] = useState(false);
  const [queue, setQueue] = useState<ScoreQueue>('all');
  const rated = rows.filter((r) => r.score.value != null);
  const some = rows.filter((r) => r.claims.length);
  const shown = filterScoreRows(some, queue);
  const none = rows.filter((r) => !r.claims.length);
  const known = rows.reduce((a, r) => a + r.score.n, 0);
  const ranges = rated.filter((r) => r.row.claims != null);
  const lead = rated.filter((r) => r.row.claims == null).sort((a, b) => b.score.n - a.score.n)[0];
  return (
    <section className="border-b border-line bg-bg px-5 py-5" aria-label="What it said, and what happened">
      <h2 className="text-section font-semibold">What it said, and what happened</h2>
      <Intro
        className="mb-3 mt-0.5 text-body text-muted"
        more={
          <>
            {SAID_DEFINITIONS.heldUp} A shipment counts from a week after its planned delivery, so that early arrivals do not flatter the rate. {SAID_DEFINITIONS.saidMiss} Each line is a different kind of claim, so they are never added together. Recorded: the log holds what was said. Worked out again: the log holds everything it was said from, and the rule uses nothing recorded later. Refused suggestions are shown with how things went without them, where that can be known.
          </>
        }
      >
        {lead
          ? `${lead.row.label}: right ${pct(lead.score.value!)} of the time (${pct(lead.score.lo!)} to ${pct(lead.score.hi!)}). ${ranges.map((r) => `${r.row.label}: claims ${pct(r.row.claims!)}, held ${pct(r.score.value!)}. `).join('')}`
          : known
            ? `Under ${MIN_N} known outcomes for any one kind in this period, so no rate is given yet. `
            : 'Nothing said in this period has a known outcome yet. '}
        {k.workspace === 'sandbox' ? 'Practice data: every shipment here is simulated.' : 'Your team’s own live shipments only.'}
      </Intro>
      <div className="mb-2 flex flex-wrap items-center gap-1">
        {(
          [
            ['attention', 'Needs attention', 'Queue: scorecard lines needing a look'],
            ['rated', 'With a rate', 'Queue: scorecard lines with a rate'],
            ['unrated', 'No rate yet', 'Queue: scorecard lines with no rate yet'],
            ['waiting', 'Outcome not known', 'Queue: scorecard lines with outcomes not known'],
            ['refused', 'Refused', 'Queue: scorecard lines with refusals by a person'],
            ['all', 'All lines', 'Queue: every scorecard line'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted">
          {shown.length} of {some.length} shown
        </span>
      </div>
      {!shown.length && <p className="mb-2 text-[12.5px] text-muted">No lines in this queue.</p>}
      <div role="table" aria-label="Predictions and suggestions against what happened" className="text-body">
        <div role="row" className={cx(GRID, 'border-b border-line py-1.5 text-small font-medium text-muted')}>
          <span role="columnheader">What it said</span>
          <span role="columnheader" className="text-right">Right</span>
          <span role="columnheader" className="hidden text-right md:block">Typical miss</span>
          <span role="columnheader" className="hidden text-right md:block">Outcome not known</span>
          <span role="columnheader" className="hidden text-right lg:block">Refused by a person</span>
        </div>
        {shown.map((r, i) => {
          const on = open === r.row.id;
          const waiting = r.open + r.unknown;
          return (
            <Fragment key={r.row.id}>
              {shown[i - 1]?.row.kind !== r.row.kind && <div role="row"><h3 role="cell" className="pb-1 pt-3 text-small font-semibold text-muted">{KIND_LABEL[r.row.kind]}</h3></div>}
              <div role="row" className={cx(GRID, 'border-b border-line2 py-2', on && 'bg-hover')} data-testid={`said-${r.row.id}`}>
                <div role="cell" className="min-w-0">
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : r.row.id)} className="flex w-full items-start gap-1.5 text-left hover:underline">
                    <Chevron open={on} className="mt-1" />
                    <span className="min-w-0">{r.row.label}</span>
                  </button>
                  <div className="pl-[18px] text-small text-muted">
                    {r.row.basis === 'rebuilt' ? 'Worked out again' : 'Recorded'}, {r.claims.length.toLocaleString('en-IN')} said
                    <span className="md:hidden">
                      {r.miss?.value != null || r.back != null ? `. Typical ${r.miss?.value != null ? 'miss' : 'credit'} ${off(r)}` : ''}
                      {waiting ? `. ${waiting} not known` : ''}
                    </span>
                    {r.refused.n > 0 && <span className="lg:hidden">. {r.refused.n} refused</span>}
                  </div>
                </div>
                <div role="cell" className="tnum min-w-0 text-right">
                  <div className="flex items-center justify-end gap-3">
                    <span className="hidden flex-1 sm:block">
                      <Strip s={r.score} claims={r.row.claims} />
                    </span>
                    <span className={cx('shrink-0', r.score.value != null ? 'font-semibold' : 'text-muted')}>{rate(r.score)}</span>
                  </div>
                  <div className="text-small text-muted">{under(r.score, r.row.claims)}</div>
                </div>
                <div role="cell" className="tnum hidden text-right md:block">
                  <div className={cx(off(r) === '—' && 'text-faint')}>{off(r)}</div>
                  <div className="text-small text-muted">{offUnder(r)}</div>
                </div>
                <div role="cell" className="tnum hidden text-right md:block">
                  <div className={cx(!waiting && 'text-faint')}>{waiting ? waiting.toLocaleString('en-IN') : '—'}</div>
                  <div className="text-small text-muted">{[r.open && `${r.open} too early`, r.unknown && `${r.unknown} cannot be told`].filter(Boolean).join(', ')}</div>
                </div>
                <div role="cell" className="tnum hidden text-right lg:block">
                  <div className={cx(!r.refused.n && 'text-faint')}>{r.refused.n || '—'}</div>
                  <div className="text-small text-muted">{without(r)}</div>
                </div>
              </div>
              {on && <div role="row"><div role="cell"><Detail r={r} now={k.now} /></div></div>}
            </Fragment>
          );
        })}
      </div>
      {none.length > 0 && (
        <p className="mt-3 max-w-[90ch] text-body text-muted">
          <span className="font-medium text-ink">Nothing said in this period: </span>
          {none.map((r) => r.row.label.toLowerCase()).join('; ')}.
        </p>
      )}
      <button type="button" aria-expanded={gaps} onClick={() => setGaps(!gaps)} className="mt-3 inline-flex items-center gap-1.5 text-body font-medium text-ai hover:underline">
        <Chevron open={gaps} /> What cannot be scored yet, and why
      </button>
      {gaps && (
        <dl className="mt-2 max-w-[90ch] space-y-2 text-body">
          {NOT_SCORED.map((x) => (
            <div key={x.what}>
              <dt className="font-medium">{x.what}</dt>
              <dd className="text-muted">{x.why}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** How the refused ones went without the suggestion, where that is known. */
function without(r: RowScore) {
  const [well, badly] = r.row.without ?? ['', ''];
  return [r.refused.well && well && `${r.refused.well} ${well}`, r.refused.badly && badly && `${r.refused.badly} ${badly}`, r.refused.unknown && `${r.refused.unknown} not known`].filter(Boolean).join(', ');
}

function Detail({ r, now }: { r: RowScore; now: number }) {
  const [all, setAll] = useState(false);
  // what is settled first, then what is still to come; each newest first
  const list = useMemo(() => {
    const settled = (c: (typeof r.claims)[number]) => c.fate.state !== 'open' && c.fate.state !== 'apart';
    return [...r.claims.filter(settled), ...r.claims.filter((c) => !settled(c))].slice(0, all ? 200 : LATEST);
  }, [r.claims, all]);
  const notes = [
    r.weak > 0 && `Of the ${r.score.k} right, ${r.weak} ${r.weak === 1 ? 'rests' : 'rest'} only on nothing having contradicted ${r.weak === 1 ? 'it' : 'them'}.`,
    r.leanH != null && Math.abs(r.leanH) >= 1 && `It leans ${ETA_MISS.format(Math.abs(r.leanH))} too ${r.leanH < 0 ? 'early: deliveries come later than it says' : 'late: deliveries come sooner than it says'}.`,
    r.expected && `The chances add up to ${r.expected.late.toFixed(1)} late of ${plural(r.expected.n, 'shipment')}; ${r.expected.seen} ${r.expected.seen === 1 ? 'was' : 'were'}.`,
    r.refused.n > 0 && `${plural(r.refused.n, 'was refused', 'were refused')}: ${without(r)}.`,
    r.apart > 0 && `${plural(r.apart, 'is', 'are')} not counted: replaced, cancelled, never decided, or not kept.`,
  ].filter(Boolean);
  return (
    <div className="animate-fade bg-panel px-4 py-4 sm:px-6">
      <p className="max-w-[90ch] text-body">
        <span className="font-medium">What counts as right. </span>
        {r.row.right}
      </p>
      {notes.length > 0 && <p className="mt-1 max-w-[90ch] text-body text-muted">{notes.join(' ')}</p>}
      <Weeks weeks={r.weeks} now={now} />
      <h4 className="mb-1 mt-4 text-body font-semibold">Latest outcomes</h4>
      <ul className="max-w-[1000px]">
        {list.map((c) => (
          <li key={c.id} className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 border-b border-line2 py-1.5 text-body sm:grid-cols-[84px_minmax(0,1fr)_minmax(0,1.2fr)]">
            <span className={cx('font-medium', STATE[c.fate.state].tone)}>{STATE[c.fate.state].word}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{c.ref}</span> {c.said}
              <span className="block text-small text-muted">Said {day(c.saidAt)}</span>
            </span>
            <span className="col-start-2 text-muted sm:col-start-3">{c.fate.why}</span>
          </li>
        ))}
      </ul>
      {r.claims.length > list.length && !all && (
        <Btn kind="line" className="mt-2" onClick={() => setAll(true)}>
          {r.claims.length > 200 ? 'Show the latest 200' : `Show all ${r.claims.length}`}
        </Btn>
      )}
    </div>
  );
}

/** By the week it was said: how many were right, wrong or not known, and the rate where a week has enough. */
function Weeks({ weeks, now }: { weeks: Week[]; now: number }) {
  if (!weeks.length) return null;
  const last = Math.min(weeks[weeks.length - 1].start, now);
  const from = Math.max(weeks[0].start, last - (WEEKS - 1) * WEEK);
  const by = new Map(weeks.map((w) => [w.start, w]));
  const shown = Array.from({ length: Math.round((last - from) / WEEK) + 1 }, (_, i) => by.get(from + i * WEEK) ?? { start: from + i * WEEK, right: 0, wrong: 0, notKnown: 0, refused: 0, score: { k: 0, n: 0, value: null, lo: null, hi: null, few: true } });
  const max = Math.max(1, ...shown.map((w) => w.right + w.wrong + w.notKnown));
  const h = (v: number) => (v ? Math.max(2, Math.round((v / max) * 88)) : 0);
  const earlier = weeks.filter((w) => w.start < from).length;
  const text = (w: Week) => `Week of ${day(w.start)}: ${w.right} right, ${w.wrong} wrong, ${w.notKnown} not known${w.refused ? `, ${w.refused} refused` : ''}${w.score.value != null ? `. ${pct(w.score.value)} right, range ${pct(w.score.lo!)} to ${pct(w.score.hi!)}` : w.score.n ? '. Too few for a rate' : ''}`;
  return (
    <figure className="mt-4 max-w-[1000px]">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
        <span className="text-body font-semibold text-ink">By the week it was said</span>
        {(['right', 'wrong', 'notKnown'] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: COLOUR[s], opacity: s === 'notKnown' ? 0.35 : 1 }} /> {s === 'right' ? 'Right' : s === 'wrong' ? 'Wrong' : 'Not known'}
          </span>
        ))}
        {earlier > 0 && <span>The last {WEEKS} weeks</span>}
      </figcaption>
      <ol className="mt-2 flex items-end gap-1 sm:gap-2">
        {shown.map((w, i) => (
          <li key={w.start} title={text(w)} className="min-w-0 max-w-[72px] flex-1 text-center">
            <span className="sr-only">{text(w)}</span>
            <span aria-hidden="true">
              <span className={cx('tnum block text-label text-muted', (shown.length - 1 - i) % 3 !== 0 && 'max-sm:invisible')}>{w.score.value != null ? pct(w.score.value) : w.score.n ? <span className="text-faint">few</span> : ' '}</span>
              <span className="flex h-[92px] flex-col justify-end gap-0.5 border-b border-[var(--axis)]">
                {(['notKnown', 'wrong', 'right'] as const).map((s) => w[s] > 0 && <span key={s} className="block w-full rounded-[2px]" style={{ height: h(w[s]), background: COLOUR[s], opacity: s === 'notKnown' ? 0.35 : 1 }} />)}
              </span>
              <span className={cx('tnum mt-0.5 block whitespace-nowrap text-label text-muted', (shown.length - 1 - i) % 3 !== 0 && 'max-sm:invisible')}>{day(w.start)}</span>
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
