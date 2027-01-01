// The opening of the public check page (#1621): one made-up freight invoice beside what was agreed. The visitor marks the lines that
// look wrong, then the page's own check marks it, as somebody in accounts would, with a red pen.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AGREED, CARRIER, check, CUSTOMER, LINES, NUMBER, rupees, TOTAL, type Mistake } from './practice';
import './check.css';

type State = { at: 'play' } | { at: 'checking' } | { at: 'failed' } | { at: 'done'; found: Mistake[] };

const PHONE = '(max-width: 639px)';
const isPhone = () => matchMedia(PHONE).matches;
const onPhone = (then: () => void) => {
  const m = matchMedia(PHONE);
  m.addEventListener('change', then);
  return () => m.removeEventListener('change', then);
};

export default function Opening({ onSample, onOwn }: { onSample: () => void; onOwn: () => void }) {
  const [marked, setMarked] = useState<ReadonlySet<number>>(new Set());
  const [state, setState] = useState<State>({ at: 'play' });
  const [count, setCount] = useState<number | null>(null); // how many lines are wrong, once the check has said so
  const head = useRef<HTMLHeadingElement>(null);
  const done = state.at === 'done';
  const phone = useSyncExternalStore(onPhone, isPhone); // where most come from an email, with no files to hand

  // the check runs while the visitor reads: it says how many there are to find, and the answer is there when it is asked for
  useEffect(() => {
    const t = setTimeout(() => void check().then((f) => setCount(f.length), () => undefined), 1200);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!done) return;
    head.current?.focus({ preventScroll: true });
    head.current?.scrollIntoView({ block: 'start' });
  }, [done]);

  const toggle = (i: number) =>
    setMarked((m) => {
      const n = new Set(m);
      if (!n.delete(i)) n.add(i);
      return n;
    });
  const run = async () => {
    setState({ at: 'checking' });
    try {
      setState({ at: 'done', found: await check() });
    } catch {
      setState({ at: 'failed' });
    }
  };
  const again = () => {
    head.current?.focus();
    setMarked(new Set());
    setState({ at: 'play' });
  };

  const found = state.at === 'done' ? state.found : [];
  const showed = done && !marked.size; // asked for the answer without trying
  const by = new Map(found.map((f) => [f.line, f]));
  const got = found.filter((f) => marked.has(f.line)).length;
  const wrongly = done ? [...marked].filter((i) => !by.has(i)).length : 0;
  const over = found.reduce((t, f) => t + f.over, 0);

  return (
    <section className="ck" data-at={state.at} aria-label="Find the mistakes on a freight invoice">
      <div className="ck-side">
        <p className="ck-name">Check a freight invoice against what was agreed</p>
        {done ? (
          <>
            <h1 ref={head} tabIndex={-1}>
              {showed ? `${found.length} of the ${LINES.length} are wrong.` : got === found.length ? `You found all ${got}.` : `You found ${got} of ${found.length}.`}
            </h1>
            <Engraved text={`₹${rupees(over)}`} label={`₹${rupees(over)} too much`} red />
            <p className="ck-lead">
              too much on this one invoice of ₹{rupees(TOTAL)}, before tax.{wrongly ? ` You also marked ${wrongly} ${wrongly === 1 ? 'line that is' : 'lines that are'} right.` : ''} The check found {found.length === 4 ? 'all four' : `all ${found.length}`} in your browser just now. <button type="button" className="ck-link" onClick={again}>Start again</button>
            </p>
          </>
        ) : (
          <>
            <h1 ref={head} tabIndex={-1}>Some of these lines are wrong.</h1>
            <p className="ck-do">Pick a line you think is wrong.</p>
          </>
        )}
        <Slip />
      </div>

      <div className="ck-sheet">
        <Guilloche />
        <div className="ck-head">
          <div>
            <b>{CARRIER}</b>
            <span>Freight invoice {NUMBER}</span>
          </div>
          <div>
            <span>To {CUSTOMER}</span>
            <span>Nhava Sheva to Rotterdam, 12 November 2026</span>
          </div>
        </div>
        <p className="ck-made">Made up. No real companies. <span>Amounts before tax.</span></p>
        <ol className="ck-lines" role="list">
          {LINES.map((l, i) => {
            const f = by.get(i);
            const mine = marked.has(i);
            const say = `${l.charge}${l.ref ? `, container ${l.ref}` : ''}, ₹${rupees(l.amount)}`;
            const row = (
              <>
                <span className="ck-n">{i + 1}</span>
                <span className="ck-what">
                  {l.charge}
                  {l.ref && <small>{l.ref}</small>}
                </span>
                <span className="ck-amt">
                  {l.ref ? rupees(l.amount) : <Engraved text={`₹${rupees(l.amount)}`} label={rupees(l.amount)} />}
                  {!done && mine && <Ring seed={i} />}
                  {f && <Strike seed={i} />}
                  {f && <ins><span className="ck-sr">should be </span>{rupees(l.amount - f.over)}</ins>}
                </span>
              </>
            );
            return (
              <li key={i} data-line={i} data-total={l.ref ? undefined : ''} data-wrong={f ? '' : undefined} style={{ '--i': found.findIndex((x) => x.line === i) } as React.CSSProperties}>
                {done ? <div className="ck-row">{row}</div> : <button type="button" className="ck-row" aria-pressed={mine} aria-label={say} disabled={state.at === 'checking'} onClick={() => toggle(i)}>{row}</button>}
                {f && (
                  <p className="ck-why">
                    <span>{f.why}</span> <b>₹{rupees(f.over)} too much.</b>
                    <em>{showed ? '' : mine ? 'You found it' : 'You missed it'}</em>
                  </p>
                )}
                {done && !f && mine && <p className="ck-why fine"><span>This one is as agreed.</span></p>}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="ck-acts">
        {done ? (
          <>
            <button type="button" className="ck-btn main" onClick={phone ? onSample : onOwn}>{phone ? 'See a full report' : 'Now check your own invoices'}</button>
            <button type="button" className="ck-link" onClick={phone ? onOwn : onSample}>{phone ? 'Check your own invoices' : 'No files to hand? Try six months of made-up ones'}</button>
          </>
        ) : (
          <>
            <p className="ck-next" role="status">{next(marked.size, count)}</p>
            <button type="button" className={marked.size ? 'ck-btn main' : 'ck-btn'} disabled={state.at === 'checking'} onClick={() => void run()}>
              {state.at === 'checking' ? 'Checking…' : 'Show me'}
            </button>
          </>
        )}
        {state.at === 'failed' && <p role="alert" className="ck-fail">The check did not load. Look at your connection and press again.</p>}
      </div>
    </section>
  );
}

/** What to do now. It counts the marks, and never says whether one is right before the answer is asked for. */
export function next(marks: number, wrong: number | null): string {
  if (!marks) return '';
  if (wrong === null) return `${marks} marked. Mark more, or see the answer.`;
  if (marks < wrong) return `${marks} marked, ${wrong - marks} to go. Or see the answer now.`;
  return marks === wrong ? `${marks} marked. See how you did.` : `${marks} marked, but only ${wrong} are wrong.`;
}

function Slip() {
  return (
    <div className="ck-slip">
      <h2>What was agreed</h2>
      <p>For each 40 ft container</p>
      <dl>
        {AGREED.map((a) => (
          <div key={a.charge}><dt>{a.charge}</dt><dd>{rupees(a.amount)}</dd></div>
        ))}
      </dl>
      <p>No other charges.</p>
    </div>
  );
}

/** A figure cut in lines, the way a value is cut into a banknote. */
function Engraved({ text, label, red }: { text: string; label: string; red?: boolean }) {
  const id = red ? 'ck-er' : 'ck-ei';
  const w = text.length * 27;
  return (
    <svg className={red ? 'ck-eng red' : 'ck-eng'} viewBox={`0 0 ${w} 58`} role="img" aria-label={label}>
      <defs>
        <pattern id={id} width="8" height="2.6" patternUnits="userSpaceOnUse"><path d="M0 1.300h8" stroke="currentColor" strokeWidth="1.75" /></pattern>
      </defs>
      <text x="1" y="47" textLength={w - 4} lengthAdjust="spacingAndGlyphs" fontSize="52" fill={`url(#${id})`} stroke="currentColor" strokeWidth=".6">{text}</text>
    </svg>
  );
}

// ---------- the pen ----------
/** A hand's wobble, the same for a line each time it is drawn. */
const wob = (seed: number, k: number) => Math.sin(seed * 12.9 + k * 78.2) * 0.5;

function Ring({ seed }: { seed: number }) {
  const p = (a: number, k: number, r = 1) => `${(50 + Math.cos(a) * (47 + wob(seed, k) * 5) * r).toFixed(1)} ${(20 + Math.sin(a) * (17 + wob(seed, k + 9) * 3) * r).toFixed(1)}`;
  const a0 = -2.5;
  let d = `M${p(a0, 0)}`;
  for (let i = 1; i <= 7; i++) d += `Q${p(a0 + (i - 0.5) * 0.96, i, 1.12)} ${p(a0 + i * 0.96, i, i === 7 ? 1.05 : 1)}`;
  return <svg className="ck-pen pen-ring" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d={d} pathLength={1} /></svg>;
}
function Strike({ seed }: { seed: number }) {
  return <svg className="ck-pen pen-strike" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d={`M-4 ${25 + wob(seed, 1) * 6}Q30 ${17 + wob(seed, 2) * 6} 52 ${21 + wob(seed, 3) * 5}T106 ${14 + wob(seed, 4) * 6}`} pathLength={1} /></svg>;
}

/** The band across the head of the sheet: the rosette work of a printed value, drawn once. */
function Guilloche() {
  const d = useMemo(() => {
    let s = '';
    for (let k = 0; k < 14; k++) {
      const ph = (k / 14) * Math.PI * 2;
      for (let x = 0; x <= 720; x += 6) {
        const t = (x / 720) * Math.PI * 2;
        const y = 34 + 15 * Math.sin(t * 6 + ph) * Math.cos(t * 1.5) + 12 * Math.sin(t * 9 - ph * 2);
        s += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
      }
    }
    return s;
  }, []);
  return <svg className="ck-guil" viewBox="0 0 720 68" preserveAspectRatio="none" aria-hidden="true"><path d={d} /></svg>;
}
