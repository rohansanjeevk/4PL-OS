// The three steps for a visitor's own files (#1621): add the invoices, add the agreed rates, see what does not match. One is open
// at a time; the next opens when the last is done, and any step can be opened again. The page itself is the guide.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Btn, cx } from '@/ui/bits';
import type { CheckParts } from '@/ui/InvoiceCheck';
import { GaveWayNote, ReadAsLine } from '@/ui/checkreads';
import type { ProspectFile } from '@/kernel/prospect';
import { rowsToFile, saveFile } from '@/ui/xlsx';
import { blankName, blankRows } from './blank';
import { invoicesRead, leftOut, ratesRead } from './understood';

export const PAGE = 'https://4pl-os.pages.dev/check';
export const MAIL = 'rohan@mail.ceo-dashboards.com';
export const mailto = (to: string, subject: string, body = '') => `mailto:${to}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ''}`;
const big = 'inline-flex min-h-11 items-center rounded-control border border-line bg-raise px-4 text-body font-medium hover:bg-hover';

/** What the check does not look at. In the report too, so it goes with a printed or saved copy. */
export const LIMITS = [
  'Whether an extra service, such as loading or waiting, was really given.',
  'Whether the distance or the weight on the invoice is right.',
  'Rates charged per tonne-kilometre. Those lines need a person.',
];

type N = 1 | 2 | 3;

/** Bring what needs an answer to where it is seen, and put the focus on it: under its step's heading where both fit. */
function bring(el: HTMLElement) {
  const room = innerHeight - 70; // less the help bar
  const box = el.getBoundingClientRect();
  const step = el.closest('[data-step]') ?? el;
  const together = box.bottom - step.getBoundingClientRect().top <= room;
  (together ? step : el).scrollIntoView({ block: together || box.height > room ? 'start' : 'center' });
  el.focus({ preventScroll: true });
}
/** Something a step waits for: a question, a column to choose, or the rows of PDFs. It has the focus when it comes. */
function Need({ open, of, children }: { open: boolean; of: unknown; children: ReactNode }) {
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => at.current?.offsetParent && bring(at.current));
    return () => cancelAnimationFrame(id);
  }, [open, of]);
  return (
    <div ref={at} tabIndex={-1} className="outline-none" data-need={open ? 'open' : 'done'}>
      {children}
    </div>
  );
}

export function Steps({ p }: { p: CheckParts }) {
  const [noRates, setNoRates] = useState(false);
  const invoices = p.reads.invoices;
  const rates = p.reads.rates;
  const done1 = !!invoices?.items.length && !invoices?.refused && !p.review;
  const haveRates = !!rates?.items.length && !rates?.refused && !p.rateReview && !p.need('rates')?.open;
  // a rate file that was chosen and could not be read has to be put right or taken away first
  const done2 = haveRates || (noRates && !p.files.rates && !p.rateReview);
  const [open, setOpen] = useState<N>(() => (done1 ? (done2 ? 3 : 2) : 1));
  const heads = useRef<Partial<Record<N, HTMLButtonElement | null>>>({});
  const go = (n: N) => {
    setOpen(n);
    // the keyboard and a screen reader move on with the page
    requestAnimationFrame(() => {
      // what the step is waiting for comes before its heading
      const need = document.querySelector<HTMLElement>(`#step-${n} [data-need='open']`);
      if (need) return bring(need);
      heads.current[n]?.focus({ preventScroll: true });
      heads.current[n]?.scrollIntoView({ block: 'nearest' });
    });
  };
  const [inv, rat] = [p.files.invoices?.rows, p.files.rates?.rows];
  const was = useRef({ done1, done2, inv, rat, loaded: p.loaded });
  useEffect(() => {
    const b = was.current;
    was.current = { done1, done2, inv, rat, loaded: p.loaded };
    if (b.loaded && !p.loaded) {
      setNoRates(false);
      return go(1);
    }
    // done for the first time, or done again with another file; putting a column right does not move anybody on
    if (done1 && (!b.done1 || inv !== b.inv)) return go(done2 ? 3 : 2);
    if (!done1 && b.done1) return go(1);
    if (done1 && done2 && (!b.done2 || rat !== b.rat)) go(3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done1, done2, inv, rat, p.loaded]);

  const read = (f: 'invoices' | 'rates') => {
    const r = p.reads[f];
    // nothing is counted while its columns are not known: the step asks for them instead
    if (!r || p.need(f)?.columns) return null;
    return { words: f === 'invoices' ? invoicesRead(r as NonNullable<typeof invoices>) : ratesRead(r as NonNullable<typeof rates>), out: leftOut(r.errors, p.files[f]?.examples ?? 0) };
  };
  const has = (f: 'invoices' | 'rates') => !!p.files[f] || !!(f === 'invoices' ? p.review : p.rateReview);
  const needed = (f: 'invoices' | 'rates', review: ReactNode) => {
    if (review) return <Need key="review" open of="review">{review}</Need>;
    const n = p.need(f);
    return n && <Need key={n.columns ? (p.reads[f]?.notBills ? 'other' : 'columns') : 'question'} open={n.open} of={p.files[f]?.rows}>{n.body}</Need>;
  };
  const step = (n: N, title: string, done: boolean, summary: ReactNode, locked: boolean, body: ReactNode) => (
    <li key={n} className="rounded-card border border-line bg-panel" data-step={n} data-done={done || undefined}>
      <h3>
        <button
          ref={(e) => void (heads.current[n] = e)}
          type="button"
          aria-expanded={open === n}
          aria-controls={`step-${n}`}
          disabled={locked}
          onClick={() => go(n)}
          className="flex min-h-14 w-full items-center gap-3 rounded-card px-4 py-3 text-left disabled:cursor-not-allowed"
        >
          <span className={cx('tnum grid h-7 w-7 shrink-0 place-items-center rounded-full border text-body font-semibold', done ? 'border-ok text-ok' : open === n ? 'border-ink bg-ink text-bg' : 'border-line text-muted')} aria-hidden>
            {done ? '✓' : n}
          </span>
          <span className="min-w-0 flex-1">
            <span className={cx('block text-section font-semibold', locked && 'text-muted')}>
              <span className="sr-only">Step {n} of 3{done ? ', done' : ''}: </span>
              {title}
            </span>
          </span>
          {done && open !== n && <span className="shrink-0 text-small text-ai">Change</span>}
        </button>
      </h3>
      {summary && <div className="px-4 pb-3 pl-14 text-body" role="status" data-testid={`understood-${n}`}>{summary}</div>}
      <div id={`step-${n}`} hidden={open !== n} className="space-y-4 border-t border-line px-4 py-4 sm:pl-14">
        {body}
      </div>
    </li>
  );
  const said = (f: 'invoices' | 'rates') => {
    const r = read(f);
    return r && (
      <>
        <p className="font-medium">{r.words}</p>
        {p.reads[f]?.readAs && <ReadAsLine r={p.reads[f].readAs} />}
        <GaveWayNote f={f} gave={p.files[f]?.gave} />
        {r.out.length > 0 && (
          <ul className="mt-1 list-disc pl-5 text-small text-muted">
            {r.out.slice(0, 4).map((x) => (
              <li key={x}>{x}</li>
            ))}
            {r.out.length > 4 && <li>And {r.out.length - 4} other reasons, listed in the step under “Problems by row”.</li>}
          </ul>
        )}
      </>
    );
  };

  return (
    <section className="bg-bg px-5 pb-6" aria-label="Three steps">
      <div className="mx-auto max-w-[1000px] space-y-3">
        {p.simulated && (
          <p className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-amberbg px-4 py-2 text-body text-amber">
            <span>You are looking at a made-up company. Its files are filled in below, so you can see what each step looks like when it is done.</span>
            <Btn kind="line" className="!min-h-11" onClick={p.clear}>
              Start with my own
            </Btn>
          </p>
        )}
        {p.status}
        <ol className="space-y-3">
          {step(1, 'Add your invoices', done1, said('invoices'), false, (
            <>
              {needed('invoices', p.review)}
              {!has('invoices') && (
                <>
                  <p className="max-w-[70ch] text-body">Bring the invoices your carriers sent you, from one month or more. PDF, Excel or CSV; as many PDFs as you like.</p>
                  <Picture f="invoices" />
                </>
              )}
              {p.slot('invoices')}
              {!has('invoices') && <Blank f="invoices" text="No list of your own? Fill in our blank invoice sheet" />}
              {!has('invoices') && <p className="md:hidden">
                <a className={big} href={mailto('', 'Check our freight invoices', `Open this on the computer where the invoices are:\n${PAGE}\n\nIt compares freight invoices with the agreed rates. The files stay in the browser.`)}>
                  Email this link to myself
                </a>
                <span className="mt-1 block text-small text-muted">For when your invoices are on another computer. It opens your own mail app.</span>
              </p>}
            </>
          ))}
          {step(2, 'Add the rates you agreed', done2, said('rates') ?? (done2 ? <p>Going on without agreed rates. Prices will not be compared.</p> : null), !done1, (
            <>
              {needed('rates', p.rateReview)}
              {!has('rates') && (
                <>
                  <p className="max-w-[70ch] text-body">Bring the rate card, contract or quote that says what each carrier may charge. PDF, Excel or CSV.</p>
                  <Picture f="rates" />
                </>
              )}
              {p.slot('rates')}
              {!has('rates') && <Blank f="rates" text="Rates only in emails? Copy them into our blank rate sheet" />}
              {!has('rates') && (
                <div className="border-t border-line pt-4">
                  <button type="button" className={big} onClick={() => (setNoRates(true), noRates ? go(3) : undefined)}>
                    I don’t have my rates to hand
                  </button>
                  <p className="mt-1 max-w-[70ch] text-small text-muted">You can still find invoices billed twice, sums that do not add up and GST that does not fit. It cannot tell you whether a price is right. You can come back and add the rates later.</p>
                </div>
              )}
            </>
          ))}
          {step(3, 'See what doesn’t match', p.reported, null, !done1 || !done2, (
            <>
              <p className="max-w-[70ch] text-body">
                {haveRates ? 'Each line of your invoices is compared with the rates you agreed, and with your other invoices.' : 'Your invoices are compared with each other, and their sums and tax are worked out again.'} It happens here, in your browser.
              </p>
              {/* beside a real result its made-up figures would read as part of it */}
              {!p.reported && <Mismatch />}
              <label className="block text-body">
                <span className="mb-1 block text-muted">Your company, for the top of the report (optional)</span>
                <input className="h-11 w-full max-w-sm rounded-control border border-line bg-raise px-3 text-body" value={p.who} onChange={(e) => p.setWho(e.target.value)} aria-label="Your company’s name" />
              </label>
              <details>
                <summary className="cursor-pointer text-body">Add a shipment export too (optional)</summary>
                <p className="my-2 max-w-[70ch] text-small text-muted">Excel or CSV from your own system, one row per shipment and carrier. With it, the check also covers billing before delivery, missing proof of delivery, and demurrage against the port dates.</p>
                {p.slot('shipments')}
              </details>
              <Btn kind="solid" className="!min-h-11 !px-5" disabled={!p.ready || p.busy} onClick={p.run}>
                {p.busy ? 'Checking…' : p.reported ? 'Check again' : 'Check my invoices'}
              </Btn>
            </>
          ))}
        </ol>
        {!p.reported && (
          <div className="max-w-[70ch] pt-2 text-body" data-testid="limits">
            <h3 className="font-semibold">What this can’t tell you</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              {LIMITS.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        )}
        {p.loaded && !p.simulated && (
          <Btn kind="line" className="!min-h-11" onClick={p.clear}>
            Clear my files and start again
          </Btn>
        )}
      </div>
    </section>
  );
}

/** A small picture of a sheet that works: the blank sheet's own example rows. */
function Picture({ f }: { f: 'invoices' | 'rates' }) {
  const [head, ...rows] = blankRows(f);
  // enough columns to know the thing by, without scrolling on a phone
  const show = (f === 'invoices' ? ['Invoice number', 'Shipment reference', 'Charge', 'Amount'] : ['Origin', 'Destination', 'Charge', 'Rate']).map((x) => head.indexOf(x));
  return (
    <figure className="max-w-md">
      <table className="tnum !table w-full border-collapse border border-line bg-raise text-small" aria-label={f === 'invoices' ? 'Example of an invoice sheet' : 'Example of a rate sheet'}>
        <thead>
          <tr className="bg-bg text-left text-muted">
            {show.map((i) => (
              <th key={i} className="border border-line px-2 py-1 font-medium">{head[i]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, k) => (
            <tr key={k}>
              {show.map((i) => (
                <td key={i} className="border border-line px-2 py-1">{/^\d+$/.test(r[i]) ? Number(r[i]).toLocaleString('en-IN') : r[i]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-1 text-small text-muted">{f === 'invoices' ? 'A good example, made up. One row for each bill or for each charge: both are read. Your own column names are fine.' : 'A good example, made up: one row for each rate. Your own column names are fine.'}</figcaption>
    </figure>
  );
}

function Mismatch() {
  return (
    <figure className="max-w-md">
      <dl className="tnum grid grid-cols-3 rounded-card border border-line bg-raise text-body">
        {([['Billed', '₹48,500', ''], ['Agreed', '₹45,000', ''], ['To ask about', '₹3,500', 'text-red']] as const).map(([k, v, c]) => (
          <div key={k} className="border-r border-line px-3 py-2 last:border-r-0">
            <dt className="text-small text-muted">{k}</dt>
            <dd className={cx('font-semibold', c)}>{v}</dd>
          </div>
        ))}
      </dl>
      <figcaption className="mt-1 text-small text-muted">What a finding looks like, made up: freight from Pune to Delhi billed above the agreed rate.</figcaption>
    </figure>
  );
}

function Blank({ f, text }: { f: Extract<ProspectFile, 'invoices' | 'rates'>; text: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <p>
      <Btn
        kind="line"
        className="!min-h-11"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            saveFile(await rowsToFile(blankRows(f), blankName(f)), blankName(f));
          } finally {
            setBusy(false);
          }
        }}
      >
        {text}
      </Btn>
      <span className="mt-1 block text-small text-muted">An Excel file. Its two example rows are left out of the check, so you may leave them in.</span>
    </p>
  );
}

/** What to do with the report, in order: under its figures, so it is on the screen with the answer. */
export function Next({ buttons }: { buttons: ReactNode }) {
  return (
    <section aria-labelledby="then">
      <h2 id="then" className="text-section font-semibold">What to do next</h2>
      <div className="mt-2">{buttons}</div>
      <ol className="mt-3 max-w-[70ch] list-decimal space-y-1 pl-5 text-body">
        <li><b className="font-semibold">Look at the evidence.</b> Every finding says which line it is about and what it was compared with. Open that invoice and check it yourself.</li>
        <li><b className="font-semibold">Ask the carrier.</b> Send them the lines you agree with and ask for an explanation or a credit note.</li>
        <li><b className="font-semibold">Print or save the report.</b> Closing this page clears it.</li>
      </ol>
      <p className="mt-2 text-body text-muted">Each finding is a question to raise, not proof of an overcharge.</p>
    </section>
  );
}
