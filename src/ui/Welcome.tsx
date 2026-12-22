// The first thing a new person sees in an empty sandbox (#1073): what the product does, as one shipment's journey, and
// the two ways in. The journey is an illustration and says so; nothing on it is a figure or a real shipment.
import { useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { Btn, cx } from './bits';

const STOPS: { when: string; what: string; os: string; tone?: 'amber' | 'ai' }[] = [
  { when: 'Ordered', what: 'An order comes in', os: 'Reads it and compares carriers and modes.' },
  { when: 'On its way', what: 'The ship sails', os: 'Follows each leg and predicts the arrival.' },
  { when: 'Trouble', what: 'The next port backs up', os: 'Warns you, and shows what it saw.', tone: 'amber' },
  { when: 'Your call', what: 'You choose the way out', os: 'Sets out the options. Nothing reaches a client until you approve it.', tone: 'ai' },
  { when: 'Settled', what: 'Delivered and invoiced', os: 'Checks the carrier’s bill against the contract.' },
];

export function Welcome({ onTour, onClose }: { onTour?: () => void; onClose: () => void }) {
  const k = useKernelData();
  const actions = useKernelActions();
  const [made, setMade] = useState<number | null>(null);
  const empty = !k.list.length;
  const load = async () => {
    setMade(0);
    try {
      await actions.simGenerate(100, setMade);
    } finally {
      setMade(null);
    }
  };
  return (
    <div className="scroll-y h-full">
      <div className="mx-auto flex min-h-full max-w-[1120px] flex-col justify-center px-5 py-10 sm:px-10">
        <div className="text-small text-muted">{empty ? 'No shipments in the network yet' : 'Welcome to 4PL OS'}</div>
        <h1 className="mt-2 max-w-[22ch] text-figure font-semibold tracking-tight sm:text-display">Every shipment, from first order to final invoice.</h1>
        <p className="mt-3 max-w-[62ch] text-section text-muted">
          4PL OS watches each one, tells you early when something is going wrong, and works out what you could do about it. You decide.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {!empty ? (
            <Btn kind="solid" onClick={onClose}>
              Open the Tower
            </Btn>
          ) : k.canWrite && k.canSimulate ? (
            <Btn kind="solid" disabled={made !== null} onClick={() => void load()}>
              {made !== null ? `Creating shipments… ${made}/100` : 'Generate 100 simulated shipments'}
            </Btn>
          ) : (
            <span className="text-body text-muted">Ask the owner for Contributor access to load data.</span>
          )}
          {onTour && (
            <Btn kind="line" onClick={onTour}>
              Take the tour
            </Btn>
          )}
        </div>
        <p className="mt-3 max-w-[70ch] text-small text-muted">
          {empty && 'The practice network has sea, air, road and warehouse legs, with delays, customs holds and missing data built in. '}
          Everything in the sandbox is simulated. Your own shipments go in the live workspace, through Intake.
        </p>

        <section aria-label="One shipment, start to finish" className="mt-10 border-t border-line pt-6 sm:mt-14">
          <ol className="relative grid gap-6 md:grid-cols-5 md:gap-5">
            {/* the route: down the side on a phone, across from md */}
            <li aria-hidden="true" className="absolute bottom-10 left-[5px] top-2 w-px origin-top-left animate-grow bg-[color:var(--axis)] md:bottom-auto md:left-0 md:right-0 md:top-[6px] md:h-px md:w-auto" />
            {STOPS.map((s, i) => (
              <li key={s.when} className="relative animate-rise pl-7 md:pl-0" style={{ animationDelay: `${i * 60}ms` }}>
                <i
                  aria-hidden="true"
                  className={cx(
                    'absolute left-0 top-[3px] h-[11px] w-[11px] rounded-full border-2 ring-4 ring-[color:var(--bg)] md:static md:mb-4 md:block',
                    s.tone === 'amber' ? 'border-amber bg-amber' : s.tone === 'ai' ? 'border-ai bg-ai' : 'border-[color:var(--axis)] bg-bg',
                  )}
                />
                <div className={cx('text-small font-medium', s.tone === 'amber' ? 'text-amber' : s.tone === 'ai' ? 'text-ai' : 'text-muted')}>{s.when}</div>
                <div className="mt-0.5 text-section font-semibold">{s.what}</div>
                <div className="mt-1 text-body text-muted">{s.os}</div>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-small text-muted">An illustration, not a real shipment.</p>
        </section>
      </div>
    </div>
  );
}
