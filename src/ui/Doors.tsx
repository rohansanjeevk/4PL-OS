// Carries out a door (#1624): makes the practice data it needs, says what it is doing meanwhile, and lands on the thing itself.
// Everything it makes is simulated, with the same commands the buttons in Sim & data use.
import { useEffect, useRef, useState } from 'react';
import { marketCards, simInvoices } from '@/kernel/audit';
import { calibrationErrors } from '@/kernel/conformal';
import { arrivalDots, DOTS } from '@/kernel/journey';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { Btn, Spin } from './bits';
import { demoSend } from './demoBus';
import { DOORS, openDoor, type DoorId } from './doors';
import { openStageWith } from './openStage';
import { useUi } from './Shell';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function Doors({ id }: { id: DoorId }) {
  const k = useKernel();
  const ui = useUi();
  const now = useRef({ k, ui });
  now.current = { k, ui };
  const [step, setStep] = useState('Getting ready…');
  const [err, setErr] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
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
      const practice = K().canSimulate && K().canWrite;
      const go = now.current.ui.go;
      if (id === 'invoices') {
        setStep('Checking a made-up company’s bills…');
        await openStageWith(go, 'audit', practice ? ['Try the sample prospect'] : [], 'prospect');
        if (practice) await openStageWith(go, 'audit', ['Run the audit'], 'prospect');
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
        // the one with most to see: late, on its way, and its arrivals on both sides of the date it was due
        const best = K()
          .list.filter((s) => !s.actualDelivery && s.driftH > 12 && s.events.length > 3)
          .flatMap((s) => {
            const d = arrivalDots(s, errs, t);
            return d ? [{ s, score: Math.abs(d.late - DOTS * 0.7) }] : [];
          })
          .sort((a, b) => a.score - b.score || b.s.driftH - a.s.driftH)[0];
        go('shipments');
        if (best) {
          await wait(200);
          now.current.ui.select(best.s.id);
        }
        return;
      }
      if (id === 'plan') {
        setStep('Looking for a delay in the way of your shipments…');
        go('ops');
        const hit = () => [...(K().radar?.incidents ?? [])].sort((a, b) => b.newlyLate - a.newlyLate || b.affected.length - a.affected.length)[0];
        if (!(await until(() => (hit()?.affected.length ?? 0) > 0, 20_000))) {
          setStep('Starting a practice port strike, and waiting for the radar to notice it. About a minute…');
          await K().triggerWorldEvent('Port strike', 'INNSA', 5, 110, true);
          await until(() => (hit()?.affected.length ?? 0) > 0, 150_000);
        }
        const inc = hit();
        if (inc) demoSend('ops-convene', { loc: inc.locs[0] });
        return;
      }
      setStep('Adding agreed rates…');
      if (!K().rateCards.size) await K().publishCards(marketCards(Date.now()), true);
      await until(() => K().rateCards.size > 0);
      setStep('Making carrier invoices and checking them…');
      const invs = simInvoices(K().shipments, K().contractFor, K().invoices, Date.now(), 25);
      if (invs.length) await K().addInvoices(invs, 'sim');
      await openStageWith(go, 'audit', [], 'invoices');
    };
    run().then(
      () => alive.current && openDoor(null),
      (e) => alive.current && (console.warn('door', id, e), setErr(true)),
    );
    return () => {
      alive.current = false;
    };
  }, [id]);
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
