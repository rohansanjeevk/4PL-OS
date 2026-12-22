import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useEvolution } from '@/kernel/evolution';
import { gated, SEED } from '@/kernel/evolve';
import { awaiting, descent, headline, needReal } from '@/kernel/evooverview';
import { OTHER_DEFINITIONS, wilson } from '@/kernel/metrics';
import { Btn, cx, Stat } from './bits';
import { Def } from './Explore';
import { rel } from './format';
import { EvoCustoms } from './EvoCustoms';

const KIND = { eta: 'Arrival times', rule: 'Early warnings', customs: 'Customs clearance' };
const pct = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)}%`;
const signed = (x: number) => `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}`;

/** What the screen opens with (#839): better or not, by how much, and what waits for a person. */
export function EvoOverview({ onReview, onData }: { onReview: (id?: string) => void; onData: () => void }) {
  const k = useKernel();
  const ev = useEvolution();
  const evo = k.evo;
  const [p, setP] = useState<Awaited<ReturnType<typeof ev.standing>> | undefined>(undefined);
  const etaId = evo.active.eta?.id;
  const ruleId = evo.active.rule?.id;
  useEffect(() => {
    let dead = false;
    ev.standing().then((x) => !dead && setP(x), () => !dead && setP(null));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev.liveBench, ev.worldBench, etaId, ruleId, evo.finalSets.size]);

  const wait = awaiting(evo);
  const unproven = needReal(evo);
  const steps = descent(evo);
  const e = p?.eta ?? null;
  const r = p?.rule ?? null;
  const [lo, hi] = wilson(r?.caught ?? 0, Math.max(1, r?.late ?? 1));
  const tried = [...evo.modules.values()].filter((m) => gated(m.kind) && m.author !== 'system').length;
  const back = steps.filter((s) => s.end?.how === 'rolled back').length;
  const def = OTHER_DEFINITIONS.evoProgress;
  const rt = k.evoRuntime;
  const fault = rt.etaError ?? rt.ruleError;
  const from = !p ? '' : p.bench.source === 'world' ? `Not your freight: ${p.bench.label}.` : k.workspace === 'sandbox' ? 'From delivered practice shipments.' : 'From your delivered shipments.';
  return (
    <div data-testid="evo-overview">
      <section className="space-y-2 px-5 py-5">
        <h2 className="max-w-[60ch] text-page font-semibold" aria-live="polite">
          {p === undefined || (!p && ev.building) ? 'Working it out…' : headline(e)}
          {e && <Def name={def.name} text={def.definition} />}
        </h2>
        <p className="text-body text-muted">
          {from} {wait.length ? `${wait.length} version${wait.length === 1 ? ' waits' : 's wait'} for a decision.` : 'Nothing waits for a decision.'}
        </p>
        {fault && <p className="text-body text-red">The live version has stopped working, so the built-in one is used: {fault}</p>}
        <div className="flex flex-wrap gap-2 pt-1">
          {wait.length ? (
            <Btn kind="solid" onClick={() => onReview(wait[0].id)}>
              Review {wait.length === 1 ? 'it' : 'the newest'}
            </Btn>
          ) : e ? (
            <Btn kind="solid" onClick={() => onReview()}>
              Improve it
            </Btn>
          ) : (
            <Btn kind="solid" onClick={onData}>
              Get test data
            </Btn>
          )}
        </div>
      </section>

      {p && (
        <div className="stat-row border-y border-line bg-panel">
          {e && <Stat label="Arrival error" value={`${e.live.toFixed(1)} h`} sub={e.verdict === 'first' ? `On ${e.n.toLocaleString('en-IN')} deliveries` : `${e.first.toFixed(1)} h with the first version on the same ${e.n.toLocaleString('en-IN')} deliveries`} />}
          {e && e.verdict !== 'first' && <Stat label="Closer by" value={`${signed(e.gain.mean)} h`} tone={e.verdict === 'better' ? 'ok' : e.verdict === 'worse' ? 'red' : undefined} sub={`99% range ${signed(e.gain.lo)} to ${signed(e.gain.hi)} h`} />}
          {r && r.late > 0 && <Stat label={OTHER_DEFINITIONS.evoWarned.name} value={`${Math.round((r.caught / r.late) * 100)}%`} sub={<>Range {Math.round(lo * 100)} to {Math.round(hi * 100)}%. {r.caught.toLocaleString('en-IN')} of {r.warnings.toLocaleString('en-IN')} warnings came true<Def name={OTHER_DEFINITIONS.evoWarned.name} text={OTHER_DEFINITIONS.evoWarned.definition} /></>} />}
          <Stat label="Versions tried" value={tried.toLocaleString('en-IN')} sub={`${steps.length} went live, ${back} rolled back`} />
        </div>
      )}

      {wait.length > 0 && (
        <section className="px-5 py-4" aria-label="Waiting for a decision">
          <h3 className="mb-1 text-section font-semibold">Waiting for a decision</h3>
          <ul className="max-w-[960px]">
            {wait.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line2 py-2 text-body">
                <span className="min-w-0 flex-1 basis-[180px]">
                  <span className="font-medium">{m.title}</span>
                  <span className="block text-small text-muted">
                    {gated(m.kind) ? KIND[m.kind] : 'Other'}, {m.final?.passed ? 'passed every test' : 'passed the held-out test, final check to come'}, {rel(m.proposedAt, Date.now())}
                  </span>
                </span>
                <Btn onClick={() => onReview(m.id)}>Open</Btn>
              </li>
            ))}
          </ul>
        </section>
      )}

      {unproven.length > 0 && (
        <section className="px-5 py-4" aria-label="Needs real deliveries">
          <h3 className="mb-1 text-section font-semibold">Not proven on your real deliveries</h3>
          <p className="mb-1 text-small text-muted">These passed the held-out test, but not yet both checks on your own deliveries. They do not run in Live until they do.</p>
          <ul className="max-w-[960px]">
            {unproven.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line2 py-2 text-body">
                <span className="min-w-0 flex-1 basis-[180px]">
                  <span className="font-medium">{m.title}</span>
                  <span className="block text-small text-muted">
                    {gated(m.kind) ? KIND[m.kind] : 'Other'}, {rel(m.proposedAt, Date.now())}
                  </span>
                </span>
                <Btn onClick={() => onReview(m.id)}>Open</Btn>
              </li>
            ))}
          </ul>
        </section>
      )}

      <EvoCustoms />

      <section className="px-5 py-4" aria-label="Line of descent">
        <h3 className="mb-1 text-section font-semibold">What went live, and what it delivered</h3>
        {steps.length > 0 && <p className="mb-1 text-small text-muted">Better or worse than the version before it. A check made in the sandbox used practice shipments.</p>}
        {!steps.length ? (
          <p className="text-body text-muted">Nothing yet. The OS runs the versions it came with.</p>
        ) : (
          <ul className="max-w-[960px]" data-testid="descent">
            {steps.map((s) => (
              <li key={s.key} className="border-t border-line2 py-2.5 text-body">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <button className="text-left font-medium text-ai hover:underline" onClick={() => onReview(s.moduleId)}>
                    {s.title}
                  </button>
                  <span className={cx('text-small', !s.end ? 'text-ok' : s.end.how === 'rolled back' ? 'text-red' : 'text-muted')}>{!s.end ? 'Live now' : s.end.how === 'rolled back' ? 'Rolled back' : 'Replaced'}</span>
                </div>
                <div className="text-small text-muted">
                  {KIND[s.kind]}, went live {rel(s.at, Date.now())}, {s.by ? `approved by ${s.by === k.me ? 'you' : k.nameOf(s.by)}` : 'shipped alone'}, in place of “{s.replaced}”
                </div>
                <div className="tnum mt-0.5">
                  {s.outdated ? 'Its test was faulty, so its promise does not count' : s.promised == null ? 'No test result' : `Promised ${pct(s.promised)} in tests${s.simulated ? ' on simulated freight' : ''}`}. {s.delivered ? `Delivered ${pct(s.delivered.lift)} on ${s.delivered.n.toLocaleString('en-IN')} deliveries since.` : 'Not checked on deliveries since then yet.'}
                </div>
                {s.end?.reason && <div className="text-small text-muted">{s.end.reason}</div>}
              </li>
            ))}
            <li className="border-t border-line2 py-2.5 text-small text-muted">Before these: “{SEED.eta.title}”, “{SEED.rule.title}” and “{SEED.customs.title}”, which the OS came with.</li>
          </ul>
        )}
      </section>
    </div>
  );
}
