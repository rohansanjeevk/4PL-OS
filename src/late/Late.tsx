// The public delivery check's shell (#2160), beside the invoice check (src/check, #1621) and by the same promises: no store, no
// sign-in, no tracking. The check is the app's own (ui/LateCheck.tsx); a visitor's file is read here, held in memory and gone when
// the page closes. It speaks of no warning and no tracking updates: a list doesn't show what was known on a day, and neither is here.
import { Suspense, useRef, useState } from 'react';
import { lazyAgain, LoadAgain } from '@/ui/again';
import { Waiting } from '@/ui/bits';
import type { LateWords } from '@/ui/LateCheck';
import Opening from './Opening';

// the opening is on screen before the readers arrive
const LateCheck = lazyAgain(() => import('@/ui/LateCheck').then((m) => ({ default: m.LateCheck })));

// written here and not read from ../check/Steps, which would bring that page's parts along
const PAGE = 'https://4pl-os.pages.dev/late';
const MAIL = 'rohan@mail.ceo-dashboards.com';
const mailto = (to: string, subject: string, body = '') => `mailto:${to}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ''}`;
const CALL = mailto(MAIL, 'A 20-minute call about our deliveries', 'Hello Rohan,\n\nI would like to go through our late deliveries with you. These times suit me:\n');
const link = 'font-medium text-ai underline underline-offset-2';
const big = 'inline-flex min-h-11 items-center rounded-control border border-line bg-raise px-4 font-medium hover:bg-hover';

/** From a phone to the computer the list is on: the person's own mail app, or the address copied. */
function ToComputer({ text, className }: { text: string; className?: string }) {
  const [said, setSaid] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(PAGE);
      setSaid('Link copied.');
    } catch {
      setSaid(`The link could not be copied. It is ${PAGE.replace('https://', '')}`);
    }
  };
  return (
    <div className={`md:hidden print:hidden ${className ?? ''}`} data-testid="to-computer">
      <p className="text-body">{text}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <a className={big} href={mailto('', 'Check which shipments came late', `Open this on the computer where the shipment list is:\n${PAGE}\n\nIt shows which shipments came after the promised day. The file stays in the browser.`)}>
          Email this link to myself
        </a>
        <button type="button" className={big} onClick={() => void copy()}>
          Copy the link
        </button>
      </div>
      <p className="mt-1 min-h-[1.35em] text-small" role="status">{said}</p>
    </div>
  );
}

const WORDS: LateWords = {
  head: null,
  who: { label: 'Your company', hint: 'For the report, if you like' },
  sample: 'Use the made-up list',
  cannot: 'A list shows what happened, not why. It doesn’t say what caused a delay or whose fault it was, and it doesn’t show whether anybody knew beforehand.',
  audience: 'client',
  after: <ToComputer className="bg-bg px-5 pb-4" text="Is your own list on a computer? Take this page there." />,
};

export function Late() {
  const [now] = useState(() => Date.now());
  const [sample, setSample] = useState(0);
  const tool = useRef<HTMLElement>(null);
  const own = () => {
    tool.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    tool.current?.focus({ preventScroll: true });
  };
  return (
    <div className="scroll-y h-full" data-testid="late-page">
      <Opening onSample={() => setSample((n) => n + 1)} onOwn={own} />
      {/* the help bar holds to the foot from here on: over the opening it would lie on the opening's own buttons */}
      <div>
        <main>
          <section ref={tool} tabIndex={-1} aria-labelledby="own" className="bg-bg px-5 pb-4 pt-6 outline-none">
            <div className="mx-auto max-w-[1000px]">
              <h2 id="own" className="text-page font-semibold">
                Check your own list
              </h2>
              <p className="mt-1 max-w-[70ch] text-body">Your file stays in this browser. Nothing is uploaded, stored or sent, and closing the page clears it.</p>
              <ToComputer className="mt-2" text="For when your list is on another computer." />
            </div>
          </section>
          <LoadAgain last what="The check did not load." turn={sample} onAgain={() => tool.current?.focus({ preventScroll: true })}>
            <Suspense fallback={<Waiting className="p-5">Getting the check ready…</Waiting>}>
              <LateCheck now={now} samples words={WORDS} runSample={sample} />
            </Suspense>
          </LoadAgain>
          <section aria-labelledby="next" className="bg-panel px-5 py-8">
            <div className="mx-auto max-w-[1000px] space-y-2 text-body">
              <h2 id="next" className="text-section font-semibold">
                Questions, or a file it could not read?
              </h2>
              <p>
                Write to{' '}
                <a className={link} href={mailto(MAIL, 'Late delivery check')}>
                  {MAIL}
                </a>
                . Please say what the file looks like, and leave the file itself out.
              </p>
              <p>
                <a className={link} href="/check" target="_blank" rel="noopener noreferrer">
                  Were you charged too much? Check your freight invoices
                </a>
              </p>
              <p>This check is one part of 4PL OS, which follows shipments, costs and carriers in one place.</p>
              <p>
                <a className={big} href="/?try" target="_blank" rel="noopener noreferrer">
                  Try the whole app, no account needed
                </a>
              </p>
              <p className="text-small text-muted">4PL OS is new. This page uses no cookies and no tracking.</p>
            </div>
          </section>
        </main>
        <aside aria-label="Help" className="sticky bottom-0 z-10 flex flex-wrap items-center justify-center gap-x-4 border-t border-line bg-panel px-4 py-1 text-body print:hidden">
          <a className={`${link} inline-flex min-h-11 items-center`} href={mailto(MAIL, 'Stuck on the late delivery check')} title={MAIL}>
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
