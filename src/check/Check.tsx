// The public page's shell (#1621): the opening, the check itself, what it needs and cannot do, and how to reach us. The check is
// the app's own (ui/InvoiceCheck.tsx), with words for the person whose invoices they are. No store, no sign-in, no tracking: a
// visitor's files are read here, held in memory and gone when the page closes.
import { Suspense, useRef, useState, type CSSProperties } from 'react';
import { lazyAgain, LoadAgain } from '@/ui/again';
import { Waiting } from '@/ui/bits';
import type { CheckWords } from '@/ui/InvoiceCheck';
import Opening from './Opening';
import { LIMITS, MAIL, mailto, Next, Steps } from './Steps';

// the opening is on screen before the readers and the audit arrive
const InvoiceCheck = lazyAgain(() => import('@/ui/InvoiceCheck').then((m) => ({ default: m.InvoiceCheck })));

// the whole app on made-up data, with no account (#1625)
const APP = '/?try';
const CALL = mailto(MAIL, 'A 20-minute call about our freight invoices', 'Hello Rohan,\n\nI would like to go through our freight invoices with you. These times suit me:\n');
const link = 'font-medium text-ai underline underline-offset-2';

const WORDS: CheckWords = {
  head: null,
  area: 'Your company and files',
  who: { label: 'Your company', hint: 'For the report, if you like', name: 'Your company’s name', none: '' },
  sample: 'Use the made-up company',
  clear: 'Clear the files',
  made: 'Made-up company: every carrier, invoice and rate here is invented.',
  needs: 'Choose your invoices to start. Add the agreed rates to have prices compared too.',
  shipments: 'One row per shipment and carrier, from your own system. With it, the check also covers billing before delivery, missing proof of delivery and demurrage against the port dates.',
  failed: `The check could not finish. Look at the file problems shown and try again. If it still cannot finish, write to ${MAIL} and say what kind of file it is; please do not send the file.`,
  rateSheet: 'Agreed rates',
  ask: true,
  limits: LIMITS,
  dataLine: 'Your own files, read in your browser and not stored by 4PL OS.',
};

export function Check() {
  const [now] = useState(() => Date.now());
  const [sample, setSample] = useState(0);
  const tool = useRef<HTMLElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const show = (el: HTMLElement | null) => {
    if (!el) return;
    el.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  };
  return (
    <div className="scroll-y h-full" data-testid="check-page" style={{ '--below': '53px' } as CSSProperties}>
      <Opening onSample={() => setSample((n) => n + 1)} onOwn={() => show(tool.current)} />
      {/* the help bar holds to the foot from here on: over the opening it would lie on the opening's own button */}
      <div>
      <main>
        <section ref={tool} tabIndex={-1} aria-labelledby="own" className="bg-bg px-5 pb-4 pt-6 outline-none">
          <div className="mx-auto max-w-[1000px]">
            <h2 id="own" className="text-page font-semibold">
              Check your own invoices
            </h2>
            <p className="mt-1 max-w-[70ch] text-body">Your files stay in this browser. Nothing is uploaded, stored or sent, and closing the page clears them.</p>
            <p className="mt-1 max-w-[70ch] text-small text-muted">Three short steps. The check follows written rules, so a person should look at each finding before raising it.</p>
          </div>
        </section>
        <LoadAgain last what="The check did not load." turn={sample} onAgain={() => tool.current?.focus({ preventScroll: true })}>
          <Suspense fallback={<Waiting className="p-5">Getting the check ready…</Waiting>}>
            <InvoiceCheck now={now} samples="files" ratesOptional words={WORDS} runSample={sample} onReport={() => requestAnimationFrame(() => show(end.current))} report={end} next={(buttons) => <Next buttons={buttons} />} layout={(p) => <Steps p={p} />} />
          </Suspense>
        </LoadAgain>
        <section aria-labelledby="next" className="bg-panel px-5 py-8">
          <div className="mx-auto max-w-[1000px] space-y-2 text-body">
            <h2 id="next" className="text-section font-semibold">
              Questions, or a file it could not read?
            </h2>
            <p>
              Write to{' '}
              <a className={link} href={mailto(MAIL, 'Freight invoice check')}>
                {MAIL}
              </a>
              . Please say what the file looks like, and leave the file itself out.
            </p>
            <p>
              This check is one part of 4PL OS, which follows shipments, costs and carriers in one place.
            </p>
            <p>
              <a className="inline-flex min-h-11 items-center rounded-control border border-line bg-raise px-4 font-medium hover:bg-hover" href={APP} target="_blank" rel="noopener noreferrer">
                Try the whole app, no account needed
              </a>
            </p>
            <p>
              <a className={link} href="/late" target="_blank" rel="noopener noreferrer">
                Which shipments came late? Check a delivery list
              </a>
            </p>
            <p>
              Or go through your invoices together, in a free 20-minute call.{' '}
              <a className={link} href={CALL}>
                Ask for a time
              </a>
              .
            </p>
            <p className="text-small text-muted">4PL OS is new. This page uses no cookies and no tracking.</p>
          </div>
        </section>
      </main>
      <aside aria-label="Help" className="sticky bottom-0 z-10 flex flex-wrap items-center justify-center gap-x-4 border-t border-line bg-panel px-4 py-1 text-body print:hidden">
        <a className={`${link} inline-flex min-h-11 items-center`} href={mailto(MAIL, 'Stuck on the freight invoice check')} title={MAIL}>
          Stuck? Write to Rohan
        </a>
        <a className={`${link} inline-flex min-h-11 items-center`} href={CALL}>
          Free 20-minute call
        </a>
      </aside>
      </div>
    </div>
  );
}
