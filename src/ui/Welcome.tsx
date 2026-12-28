// The first thing a new person sees in an empty sandbox (#1073, #1624): four things to do, each one press from something worth
// seeing. The small pictures are illustrations in the look's own colours; nothing on them is a figure or a real shipment.
import { useState, type ReactNode } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { Btn, cx } from './bits';
import { openDoor, type DoorId } from './useDoor';

const line = { fill: 'none', stroke: 'var(--axis)', strokeWidth: 1.5 };
const bar = (x: number, y: number, w: number, c = 'var(--line)') => <rect key={`${x}-${y}`} x={x} y={y} width={w} height="6" rx="3" fill={c} />;
const PICTURE: Record<Exclude<DoorId, 'bills'>, ReactNode> = {
  // a bill beside its agreed rates, two lines ringed
  invoices: (
    <svg viewBox="0 0 320 180" className="h-full w-full" aria-hidden="true">
      <rect x="28" y="16" width="150" height="150" rx="6" fill="var(--panel)" stroke="var(--line)" />
      <rect x="198" y="44" width="96" height="104" rx="6" fill="var(--panel)" stroke="var(--line)" />
      {bar(44, 32, 62, 'var(--axis)')}
      {[58, 80, 102, 124].flatMap((y, i) => [bar(44, y, [70, 54, 78, 48][i]), bar(136, y, 26, i === 1 || i === 3 ? 'var(--red)' : 'var(--axis)')])}
      {bar(212, 58, 44, 'var(--axis)')}
      {[80, 102, 124].map((y) => bar(212, y, 66))}
      <path d="M130 74h38a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-38a5 5 0 0 1-5-5v-8a5 5 0 0 1 5-5zM130 118h38a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5h-38a5 5 0 0 1-5-5v-8a5 5 0 0 1 5-5z" fill="none" stroke="var(--red)" strokeWidth="1.8" />
      <path d="M174 83h36M174 127h36" stroke="var(--red)" strokeWidth="1.2" strokeDasharray="3 3" />
    </svg>
  ),
  late: (
    <svg viewBox="0 0 160 72" className="h-full w-full" aria-hidden="true">
      <path d="M8 56h144" {...line} />
      <path d="M92 14v48" stroke="var(--muted)" strokeWidth="1.2" strokeDasharray="3 3" />
      {[[76, 1], [84, 2], [100, 4], [108, 5], [116, 4], [124, 2], [132, 1]].flatMap(([x, n]) => Array.from({ length: n }, (_, i) => <circle key={`${x}-${i}`} cx={x} cy={50 - i * 8} r="3.200" fill={x < 92 ? 'var(--s1)' : 'var(--amber)'} />))}
      <circle cx="18" cy="56" r="4" fill="var(--ink)" />
    </svg>
  ),
  plan: (
    <svg viewBox="0 0 160 72" className="h-full w-full" aria-hidden="true">
      {[14, 36, 58].map((y, i) => (
        <g key={y}>
          <path d={`M24 ${y}C70 ${y} 70 36 104 36`} {...line} stroke={i === 1 ? 'var(--ai)' : 'var(--axis)'} />
          <circle cx="20" cy={y} r="5" fill={i === 1 ? 'var(--ai)' : 'var(--raise)'} stroke={i === 1 ? 'var(--ai)' : 'var(--axis)'} strokeWidth="1.500" />
        </g>
      ))}
      <rect x="106" y="24" width="42" height="24" rx="6" fill="var(--raise)" stroke="var(--ai)" strokeWidth="1.600" />
      <path d="M120 36l5 5 9-10" fill="none" stroke="var(--ai)" strokeWidth="2" />
    </svg>
  ),
  tower: (
    <svg viewBox="0 0 160 72" className="h-full w-full" aria-hidden="true">
      <path d="M12 22c50 0 60 12 136 12M12 36c60 0 70 0 136 0M12 50c50 0 70-10 136-12" fill="none" stroke="var(--q2)" strokeWidth="5" opacity=".6" />
      <path d="M60 46c30 0 34 14 56 14" {...line} stroke="var(--amber)" strokeWidth="2" />
      <circle cx="118" cy="60" r="4" fill="var(--amber)" />
    </svg>
  ),
};
const TEXT: Record<Exclude<DoorId, 'bills'>, { title: string; body: string; go: string }> = {
  invoices: { title: 'Check freight invoices for mistakes', body: 'See a finished report: every line charged above the agreed rate or billed twice, with the reason beside it. Then try your own files.', go: 'Open the sample report' },
  late: { title: 'See a late shipment', body: 'Where it is, why it slipped, and when it could arrive.', go: 'Open one' },
  plan: { title: 'Watch agents plan a recovery', body: 'They price the ways round a customs outage. You decide.', go: 'Start them' },
  tower: { title: 'Look around', body: 'The whole app, with 100 shipments on their way.', go: 'Go in' },
};

function Door({ id, first }: { id: Exclude<DoorId, 'bills'>; first?: boolean }) {
  const t = TEXT[id];
  return (
    <button type="button" onClick={() => openDoor(id)} className={cx('group flex h-full w-full rounded-card border border-line bg-raise text-left shadow-rest transition-shadow hover:shadow-lift', first ? 'flex-col p-5 sm:p-6' : 'items-center gap-4 p-4')}>
      <span className={cx('block shrink-0', first ? 'mb-5 h-[150px] w-full rounded-control bg-bg sm:h-[190px] lg:h-auto lg:min-h-[180px] lg:flex-1' : 'h-[64px] w-[112px] sm:h-[72px] sm:w-[144px]')}>{PICTURE[id]}</span>
      <span className="min-w-0">
        <span className={cx('block font-semibold', first ? 'text-figure tracking-tight' : 'text-section')}>{t.title}</span>
        <span className={cx('mt-1 block text-muted', first ? 'max-w-[56ch] text-section' : 'text-body')}>{t.body}</span>
        <span className={cx('mt-3 inline-flex items-center gap-2 font-medium', first ? 'rounded-control bg-ink px-3 py-1.5 text-body text-bg' : 'text-small text-ai group-hover:underline')}>
          {t.go} <span aria-hidden="true">→</span>
        </span>
      </span>
    </button>
  );
}

export function Welcome({ onTour, onClose }: { onTour?: () => void; onClose: () => void }) {
  const k = useKernelData();
  const actions = useKernelActions();
  const [made, setMade] = useState<number | null>(null);
  const load = async () => {
    setMade(0);
    try {
      await actions.simGenerate(100, setMade);
    } finally {
      setMade(null);
    }
  };
  const practice = k.canWrite && k.canSimulate; // not while looking at an earlier day, nor for a viewer: nothing can be made then
  return (
    <div className="scroll-y h-full">
      <div className="mx-auto flex min-h-full max-w-[1120px] flex-col justify-center px-4 py-8 sm:px-10">
        <h1 className="max-w-[26ch] text-figure font-semibold tracking-tight sm:text-display">Find what carriers overcharged, and what is running late.</h1>
        <p className="mt-2 max-w-[62ch] text-section text-muted">
          {practice ? 'Pick one. Each opens on made-up data, so there is nothing to set up and nothing to break.' : 'No shipments in the network yet.'}
        </p>
        {practice && <div className="mt-6 grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-4">
          <Door id="invoices" first />
          <div className="grid gap-3 lg:gap-4">
            <Door id="late" />
            <Door id="plan" />
            <Door id="tower" />
          </div>
        </div>}
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-small text-muted">
          <span className="max-w-[70ch]">Everything in the sandbox is simulated. Your own shipments go in the live workspace, through Intake.</span>
          {onTour && (
            <Btn kind="line" onClick={onTour}>
              Take the tour
            </Btn>
          )}
          {k.list.length > 0 ? (
            <Btn kind="line" onClick={onClose}>
              Open the Tower
            </Btn>
          ) : (
            k.canWrite &&
            k.canSimulate && (
              <Btn disabled={made !== null} onClick={() => void load()}>
                {made !== null ? `Creating shipments… ${made}/100` : 'Generate 100 simulated shipments'}
              </Btn>
            )
          )}
        </div>
      </div>
    </div>
  );
}
