// The Checker in the control room (#1189): what it said about each waiting proposal, and in the team its own panel: what it
// looks for, how its faults held up with people, and in the sandbox a test on planted faults.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CHECK_IDS, CHECK_LABEL, FAULT_LABEL } from '@/kernel/checker';
import { OTHER_DEFINITIONS, rateText } from '@/kernel/metrics';
import { DUTIES } from '@/kernel/agents/registry';
import type { BookedProposal } from '@/kernel/agents/book';
import { checkerRecord, HELD_OUT } from '@/kernel/agents/figures';
import type { TrialResult } from '@/kernel/checkertrial';
import { Def } from './Explore';
import { Btn, cx, Intro, Waiting } from './bits';

/** What the Checker made of a proposal, above the decision. */
export function CheckNote({ p }: { p: BookedProposal }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const acts = DUTIES[p.duty].actions[p.action]?.effects.length > 0; // a brief does nothing, so a second look is not worth a call
  const faults = [...(p.checked?.rules ?? []), ...(p.checked?.ai ?? [])];
  const ask = async () => {
    setBusy(true);
    setMsg('');
    try {
      const n = await k.lookAgain(p.id);
      setMsg(n == null ? 'Claude did not answer. The rules’ result stands.' : n ? '' : 'Claude found nothing to add.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cx('mt-2 text-small', faults.length > 0 && 'rounded-control border border-line bg-amberbg px-2.5 py-2')} data-testid="check-note">
      {faults.length > 0 && (
        <>
          <p className="font-medium text-amber">The Checker found {faults.length === 1 ? 'a fault' : `${faults.length} faults`}</p>
          <ul className="mt-0.5 space-y-0.5">
            {faults.map((f, i) => (
              <li key={i}>
                <span className="font-medium">{FAULT_LABEL[f.check]}:</span> {f.why}
                {f.by === 'ai' && <span className="text-muted"> Raised by Claude.</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-muted">
        {!faults.length && <span>The Checker’s rules found no fault.</span>}
        {acts && k.role !== 'viewer' && !p.checked?.looked && (
          <Btn busy={busy} disabled={busy} onClick={ask}>
            Ask Claude to look too
          </Btn>
        )}
        {!faults.length && p.checked?.looked && !msg && <span>Claude looked too.</span>}
        {msg && <span role="status">{msg}</span>}
      </div>
    </div>
  );
}

const SEEDS = [11, 12, 13];
export function CheckerPanel() {
  const k = useKernel();
  const r = useMemo(() => checkerRecord(k.agentBook), [k.agentBook]);
  const stopped = k.agentBook.stops.has('checker');
  const [trial, setTrial] = useState<TrialResult | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const run = async () => {
    setErr('');
    setTrial(null);
    try {
      const [m, more] = await Promise.all([import('@/kernel/checkertrial'), import('@/kernel/checkerplants')]);
      let all: TrialResult | null = null;
      for (let i = 0; i < SEEDS.length; i++) {
        setStep(i + 1);
        await new Promise((done) => setTimeout(done, 30)); // let the screen say where it is
        const one = m.runTrial([SEEDS[i]], Date.now(), [...m.PLANTS, ...more.MORE_PLANTS], 3);
        all = all ? m.addTrials(all, one) : one;
      }
      setTrial(all);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setStep(null);
    }
  };
  return (
    <div className="mt-2 rounded-card border border-line2 bg-panel p-3">
      <Intro className="text-body" more={`It looks for seven things: ${CHECK_IDS.map((c) => CHECK_LABEL[c].toLowerCase()).join(', ')}. It reads the log itself and does not take the proposal’s evidence as true. The same reading runs on carrier bookings and on the ops room’s moves before either goes ahead alone. Claude may add a fault, and can never clear one. The Checker has no mode or limit, since it does nothing by itself.`}>
        It reads every proposal again before anything is done, and sends one with a fault to a person. It can only add a reason to wait.
      </Intro>
      {stopped && <p className="mt-1.5 text-red">Stopped. Until an admin starts it again, nothing is done alone.</p>}
      <dl className="mt-2 grid gap-x-8 gap-y-1 text-small sm:grid-cols-2">
        <Row t="Waiting with a fault">{r.waiting}</Row>
        <Row
          t={
            <>
              Approved as proposed anyway <Def name={OTHER_DEFINITIONS.checkerOverruled.name} text={OTHER_DEFINITIONS.checkerOverruled.definition} align="right" />
            </>
          }
        >
          {r.decided.n ? rateText(r.decided.k, r.decided.n) : 'None decided yet'}
        </Row>
        <Row
          t={
            <>
              Catches of new kinds of fault, simulated <Def name={OTHER_DEFINITIONS.checkerHeldOut.name} text={OTHER_DEFINITIONS.checkerHeldOut.definition} />
            </>
          }
        >
          {rateText(HELD_OUT.caught.k, HELD_OUT.caught.n)}
        </Row>
        <Row t="Kinds it mostly catches, of those">
          {HELD_OUT.kinds.k} of {HELD_OUT.kinds.n}
        </Row>
      </dl>
      {k.canSimulate && (
        <div className="mt-2 border-t border-line2 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="line" busy={step != null} disabled={step != null} onClick={run}>
              Test it on planted faults
            </Btn>
            {step != null && <Waiting inline>{`Practice workspace ${step} of ${SEEDS.length}…`}</Waiting>}
            {err && <span role="alert" className="text-small text-red">{err}</span>}
            {!trial && step == null && !err && <span className="text-small text-muted">Simulated. It writes nothing.</span>}
          </div>
          {trial && <Trial t={trial} />}
        </div>
      )}
    </div>
  );
}

function Trial({ t }: { t: TrialResult }) {
  const [all, setAll] = useState(false);
  const missed = t.byPlant.filter((p) => p.caught.k < p.caught.n);
  return (
    <div className="mt-2 text-small" role="region" aria-label="Test of the Checker">
      <p className="text-amber">Simulated: faults planted in copies of practice proposals. The rules were written knowing these kinds, so expect far less from new ones.</p>
      <dl className="mt-1.5 grid gap-x-8 gap-y-1 sm:grid-cols-2">
        <Row t={<>Planted faults caught <Def name={OTHER_DEFINITIONS.checkerCaught.name} text={OTHER_DEFINITIONS.checkerCaught.definition} /></>}>{rateText(t.caught.k, t.caught.n)}</Row>
        <Row t={<>False alarms <Def name={OTHER_DEFINITIONS.checkerFalseAlarms.name} text={OTHER_DEFINITIONS.checkerFalseAlarms.definition} align="right" /></>}>{rateText(t.falseAlarms.k, t.falseAlarms.n)}</Row>
      </dl>
      <p className="mt-1 text-muted">{missed.length ? `Missed some of: ${missed.map((p) => p.label.toLowerCase()).join('; ')}.` : 'None of these kinds got past it.'}</p>
      <Btn onClick={() => setAll(!all)} aria-expanded={all}>
        {all ? 'Hide the kinds' : `Show the ${t.byPlant.length} kinds`}
      </Btn>
      {all && (
        <ul className="mt-1 divide-y divide-line2">
          {t.byPlant.map((p) => (
            <li key={p.id} className="flex justify-between gap-3 py-1">
              <span>
                {p.label} <span className="text-muted">· {CHECK_LABEL[p.check]}</span>
              </span>
              <span className="tnum shrink-0">{p.caught.n ? `${p.caught.k} of ${p.caught.n}` : 'no case'}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
const Row = ({ t, children }: { t: React.ReactNode; children: React.ReactNode }) => (
  <div className="flex flex-wrap justify-between gap-x-3">
    <dt className="text-muted">{t}</dt>
    <dd className="tnum">{children}</dd>
  </div>
);
