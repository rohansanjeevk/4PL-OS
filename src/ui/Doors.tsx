// Carries out a door (#1624): makes the practice data it needs, says what it is doing meanwhile, and lands on the thing itself.
// Everything it makes is simulated, with the same commands the buttons in Sim & data use.
import { useEffect, useRef, useState } from 'react';
import { marketCards, simInvoices } from '@/kernel/audit';
import { calibrationErrors } from '@/kernel/conformal';
import { arrivalDots } from '@/kernel/journey';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { hash } from '@/kernel/ids';
import { shipSla } from '@/kernel/sla';
import { Btn, Spin } from './bits';
import { demoSend } from './demoBus';
import { openTab } from './paths';
import { useUi } from './Shell';
import { DOORS, doorLanded, openDoor, useLanded, type DoorId } from './useDoor';

const DAY = 864e5;
const PLACE = 'INNSA';
const OUTAGE = 'Customs system outage';
/** What is on the screen now, and what to do next. */
const LANDED: Record<DoorId, string> = {
  invoices: 'A finished report on a made-up company’s bills. Each finding says what was billed, what was agreed and why it was flagged. To check your own, choose your files above the report.',
  late: 'This shipment is running late. Each dot at the end is one of twenty equally likely arrivals, judged from how past predictions turned out.',
  plan: 'We started a practice customs outage at Nhava Sheva. The agents price the ways round it, and the plan waits for you. Nothing happens unless you approve it.',
  tower: 'About 100 shipments on their way. A line that runs on past its day is late: press one to open it.',
  bills: 'Bills that do not match what was agreed are marked for review. Open one to see which line is wrong and what you can do.',
};
const NEXT_TEXT: Partial<Record<DoorId, string>> = { late: 'see a late shipment', plan: 'watch agents plan a recovery', tower: 'look around', invoices: 'the invoice check' };
const NEXT: Partial<Record<DoorId, DoorId>> = { invoices: 'late', late: 'plan', plan: 'tower', bills: 'invoices' };

/** Brings an element to the top of the pane it is in. The browser's own way moves the whole frame too, header and all. */
function toTop(el: Element | null) {
  for (let p = el?.parentElement; p; p = p.parentElement)
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) {
      p.scrollTop += el!.getBoundingClientRect().top - p.getBoundingClientRect().top - 12;
      return;
    }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Doors({ id }: { id: DoorId }) {
  const k = useKernel();
  const ui = useUi();
  const now = useRef({ k, ui });
  now.current = { k, ui };
  const [step, setStep] = useState('Getting ready…');
  const [err, setErr] = useState(false);
  const alive = useRef(true);
  const practice = k.canSimulate && k.canWrite;
  useEffect(() => {
    alive.current = true;
    setErr(false);
    const K = () => now.current.k;
    const until = async (test: () => boolean, ms = 60_000) => {
      for (const t = Date.now(); Date.now() - t < ms; await wait(100)) {
        if (!alive.current) throw new Error('left');
        if (test()) return true;
      }
      return false;
    };
    const flying = () => K().list.filter((s) => !s.actualDelivery).length;
    const landed = () => K().list.filter((s) => s.actualDelivery).length + K().archived.size;
    const data = async () => {
      if (flying() < 60) {
        await K().simGenerate(100, (n) => setStep(`Making practice shipments… ${n} of 100`));
        await until(() => flying() >= 30);
      }
      if (landed() < 20) {
        await K().simGenerate(150, (n) => setStep(`Adding two months of deliveries… ${n} of 150`), 60);
        await until(() => landed() >= 20);
      }
    };
    const run = async () => {
      const go = now.current.ui.go;
      now.current.ui.select(null); // a shipment left open would take half of the next screen
      if (id === 'invoices') {
        setStep('Checking a made-up company’s bills…');
        openTab('audit', 'prospect');
        go('audit');
        if (!practice) return;
        // ProspectAudit runs the sample while this door is open; land on what it found, not on the files above it
        const report = () => document.querySelector('[data-testid="prospect-report"]');
        await until(() => !!report());
        for (const ms of [0, 150, 400]) {
          await wait(ms); // the page above it settles in steps
          toTop(report());
        }
        return;
      }
      if (!practice) return go(id === 'plan' ? 'ops' : id === 'late' ? 'shipments' : id === 'bills' ? 'audit' : 'tower');
      await data();
      if (id === 'tower') return go('tower');
      if (id === 'late') {
        setStep('Working out when it could arrive…');
        await wait(30);
        const t = K().now;
        const done = [...K().list, ...K().archived.values()].filter((s) => s.actualDelivery != null);
        const errs = calibrationErrors(done, (evs, asOf) => [...project(evs, t, asOf).values()][0]);
        // the furthest past what its client allows, still on its way, with enough past predictions to draw its arrivals
        const best = K()
          .list.filter((s) => !s.actualDelivery && s.predictedEta > t + 864e5 && s.driftH > shipSla(s).etaDriftH)
          .sort((a, b) => b.driftH - shipSla(b).etaDriftH - (a.driftH - shipSla(a).etaDriftH))
          .find((s) => arrivalDots(s, errs, t));
        go('shipments');
        if (best) {
          await wait(200);
          now.current.ui.select(best.id);
        }
        return;
      }
      if (id === 'plan') {
        // a practice outage that is already a day old: its marks are in the practice network at once, and the radar finds them
        // by itself, as it would any other. Tried on six practice networks: the plan for it saves far more than one for
        // whatever was open anyway (#1624)
        setStep('Starting a practice customs outage at Nhava Sheva, a day old, for the radar to find…');
        const t = Date.now();
        if (!K().overlays.some((o) => o.loc === PLACE && o.end > t + 2 * DAY && o.kind === OUTAGE)) {
          const overlay = { id: hash(`${OUTAGE}|${PLACE}|${t}`).slice(0, 8), kind: OUTAGE, loc: PLACE, start: t - DAY, end: t + 5 * DAY, magnitudeH: 72, createdAt: t - DAY };
          await K().record({ type: 'WORLD_EVENT', overlay }, 'world', overlay.id);
        }
        go('ops');
        const found = () => K().radar?.incidents.find((i) => i.locs.includes(PLACE) && i.affected.length > 0);
        if (!(await until(() => !!found(), 60_000))) throw new Error('the radar did not find it');
        setStep('The radar found it. Calling the agents together…');
        const before = K().plans.length;
        demoSend('ops-convene', { loc: PLACE, id: found()!.id });
        await until(() => K().plans.length > before, 4000); // rules take a moment; Claude takes longer, and is worth watching
        return;
      }
      setStep('Adding agreed rates…');
      if (!K().rateCards.size) await K().publishCards(marketCards(Date.now()), true);
      await until(() => K().rateCards.size > 0);
      setStep('Making carrier invoices and checking them…');
      const invs = simInvoices(K().shipments, K().contractFor, K().invoices, Date.now(), 25);
      if (invs.length) await K().addInvoices(invs, 'sim');
      openTab('audit', 'invoices');
      go('audit');
      // open on a bill with something wrong in it, not on the first that is fine
      const wrong = () => [...document.querySelectorAll<HTMLButtonElement>('main button')].find((b) => b.textContent === 'To review');
      if (await until(() => !!wrong(), 5000)) wrong()!.click();
    };
    run().then(
      () => alive.current && doorLanded(),
      (e) => alive.current && (console.warn('door', id, e), setErr(true)),
    );
    return () => {
      alive.current = false;
    };
  }, [id]);
  const landed = useLanded();
  if (landed)
    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-3 sm:p-4 print:hidden">
        <div role="status" data-testid="door-note" className="pointer-events-auto w-[min(620px,100%)] rounded-card border border-line bg-raise p-4 text-body shadow-float">
          <p>
            {practice && <b className="font-semibold">Made up for practice. </b>}
            {LANDED[id]}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Btn kind="solid" onClick={() => openDoor(null)}>
              Got it
            </Btn>
            {NEXT[id] && (
              <Btn kind="line" onClick={() => openDoor(NEXT[id]!)}>
                Next: {NEXT_TEXT[NEXT[id]!]}
              </Btn>
            )}
          </div>
        </div>
      </div>
    );
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-4" role="status" data-testid="door">
      <div className="w-[min(420px,100%)] rounded-card border border-line bg-raise p-5 shadow-float">
        <p className="text-section font-semibold">{DOORS[id].label}</p>
        <p className="mt-2 flex items-center gap-2 text-body text-muted">
          {!err && <Spin />}
          {err ? 'That did not work. Close this and try again.' : step}
        </p>
        <p className="mt-3 text-small text-muted">Everything here is made up for practice.</p>
        <Btn className="mt-3" kind="line" onClick={() => openDoor(null)}>
          {err ? 'Close' : 'Stop'}
        </Btn>
      </div>
    </div>
  );
}
