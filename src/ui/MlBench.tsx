// Analytics → ML bench (#935): a person trains a prediction on the team's own history, one step at a time. Each step
// shows one decision with its default made. The data and the scoring are kernel/mlrisk.ts; training is behind the seam
// in kernel/mlengine.ts. Nothing here changes another figure in the OS or acts on a shipment.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { mlEngine } from '@/kernel/mlengine';
import { DIMENSION, RISK_FOUND, rateText, type Verdict } from '@/kernel/metrics';
import { bandOf, buildRisk, DEFAULT_LEAD_D, judgeRisk, LEADS_D, MIN_EACH, MIN_ROWS, reasons, RISK_INPUTS, riskJob, type Band, type RiskCheck, type RiskTable } from '@/kernel/mlrisk';
import type { RiskFit } from '@/kernel/work/mlforest';
import type { Mode, ShipmentState } from '@/kernel/types';
import { CLIENTS, MODE_LABEL } from '@/kernel/ref';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { useUi } from './Shell';

const SEED = 936;
const PRACTICE_N = 400;
const FIRST = 10; // rows in view before "Show all"
const STEPS = ['Question', 'Your data', 'Train', 'Result', 'Past check'] as const;
const BAR_MODEL = '#257de0';
const BAR_SIMPLE = '#f47230';
const BAND_STYLE: Record<Band, string> = { high: 'bg-redbg text-red', medium: 'bg-amberbg text-amber', low: 'bg-sel text-muted' };
const ahead = (d: number) => (d === 1 ? '1 day' : d === 7 ? 'a week' : `${d} days`);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const ships_ = (n: number) => `${n.toLocaleString('en-IN')} shipment${n === 1 ? '' : 's'}`;

interface Trained {
  table: RiskTable;
  fit: RiskFit;
  check: RiskCheck;
  ships: Map<string, ShipmentState>;
}

function Steps({ at, reach, go }: { at: number; reach: number; go: (i: number) => void }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap gap-1 border-b border-line bg-panel px-5 py-2">
      {STEPS.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            disabled={i > reach}
            aria-current={i === at ? 'step' : undefined}
            onClick={() => go(i)}
            className={cx('inline-flex min-h-7 items-center gap-1.5 rounded-control px-2.5 text-body font-medium', i === at ? 'bg-ink text-bg' : i > reach ? 'text-faint' : 'hover:bg-hover')}
          >
            <span className="tnum">{i + 1}.</span> {s}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** A share as a bar, with its count beside it. */
function Share({ label, late, n, colour }: { label: string; late: number; n: number; colour: string }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[210px_minmax(0,1fr)_110px] sm:items-center" title={rateText(late, n)}>
      <span>{label}</span>
      <span className="h-3.5 rounded-label bg-sel">
        <span className="block h-full rounded-label" style={{ width: `${n ? (late / n) * 100 : 0}%`, background: colour }} />
      </span>
      <span className="tnum sm:text-right">
        <b>{late}</b> of {n} late
      </span>
    </div>
  );
}

const Foot = ({ children }: { children: React.ReactNode }) => <div className="mt-5 flex flex-wrap items-center gap-2">{children}</div>;

export function MlBench({ ships }: { ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const ui = useUi();
  const sandbox = k.workspace === 'sandbox';
  const [step, setStep] = useState(0);
  const [lead, setLead] = useState<number>(DEFAULT_LEAD_D);
  const [client, setClient] = useState('');
  const [mode, setMode] = useState('');
  const [table, setTable] = useState<{ t: RiskTable; ships: Map<string, ShipmentState> } | null>(null);
  const [out, setOut] = useState<Trained | null>(null);
  const [busy, setBusy] = useState<'train' | 'practice' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const required = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of k.loads.values()) {
      if (!l.shipmentId) continue;
      const by = Math.min(...l.orderIds.map((id) => k.orders.get(id)?.requiredAt ?? Infinity));
      if (Number.isFinite(by)) m.set(l.shipmentId, by);
    }
    return m;
  }, [k.loads, k.orders]);

  const build = () => {
    const now = k.now;
    return { t: buildRisk({ ships: ships.values(), now, leadD: lead, scope: { client: client || undefined, mode: mode || undefined }, required: (id) => required.get(id), project: (evs, asOf) => [...project(evs, now, asOf).values()][0] }), ships };
  };
  // a changed question starts again from the data
  const change = (f: () => void) => {
    f();
    setTable(null);
    setOut(null);
    setNote(null);
  };
  const look = () => {
    setTable(build());
    setOut(null);
    setNote(null);
    setStep(1);
  };
  const practice = async () => {
    setBusy('practice');
    setNote(null);
    try {
      await k.simScale(PRACTICE_N, 180);
      setNote(`${PRACTICE_N} practice shipments added. Look at the data again to use them.`);
      setTable(null);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The practice history could not be added.');
    } finally {
      setBusy(null);
    }
  };
  const train = async () => {
    if (!table) return;
    setBusy('train');
    setNote(null);
    try {
      const fit = await mlEngine().risk(riskJob(table.t, SEED));
      setOut({ table: table.t, ships: table.ships, fit, check: judgeRisk(table.t, fit, table.ships) });
      setStep(3);
    } catch (e) {
      setNote(`Training stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(null);
    }
  };

  const open = useMemo(
    () => (out ? out.table.open.map((o, i) => ({ ...o, score: out.fit.open[i], band: bandOf(out.check, out.fit.open[i]) })).sort((a, b) => b.score - a.score) : []),
    [out],
  );
  const high = open.filter((o) => o.band === 'high').length;
  const headline =
    step < 3 || !out
      ? 'Which shipments are likely to arrive late?'
      : step === 4
        ? `Of the ${out.check.model.n} it ranked riskiest, ${out.check.model.late} were late`
        : open.length
          ? `${high} of ${ships_(open.length)} due within ${ahead(lead)} ${high === 1 ? 'is' : 'are'} at high risk of being late`
          : `No shipment on time so far is due within ${ahead(lead)}`;
  const field = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
  const reach = out ? 4 : table && !table.t.short ? 2 : table ? 1 : 0;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={sandbox ? <span className="text-amber">Practice data: these shipments are simulated.</span> : 'Trained on this team’s own shipments. A prediction is an estimate.'} />
      <Steps at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            <Intro more={<>The bench looks at shipments that have finished, as they stood some days before their planned delivery, and learns what the late ones had in common. The newest ones are held back, so you can see how it would have done. It changes no other figure in the app and contacts nobody.</>}>
              Train a prediction on your own history in five short steps. The settings are already chosen; change them only if you want to. The date, client and mode filters above do not apply here.
            </Intro>
            <div className="mt-4 grid max-w-[760px] gap-4 sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="font-medium">How far ahead</span>
                <select className={field} value={lead} onChange={(e) => change(() => setLead(Number(e.target.value)))}>
                  {LEADS_D.map((d) => (
                    <option key={d} value={d}>
                      Up to {ahead(d)} before delivery is due
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="font-medium">For which client</span>
                <select className={field} value={client} onChange={(e) => change(() => setClient(e.target.value))}>
                  <option value="">All clients</option>
                  {CLIENTS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.short}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="font-medium">By which mode</span>
                <select className={field} value={mode} onChange={(e) => change(() => setMode(e.target.value))}>
                  <option value="">All modes</option>
                  {(['ocean', 'air', 'road'] as Mode[]).map((m) => (
                    <option key={m} value={m}>
                      {MODE_LABEL[m]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Foot>
              <Btn kind="solid" onClick={look}>
                Look at the data
              </Btn>
            </Foot>
          </>
        )}

        {step === 1 && !table && (
          <Foot>
            <Btn kind="solid" onClick={look}>
              Look at the data again
            </Btn>
          </Foot>
        )}
        {step === 1 && table && (
          <>
            {table.t.short ? (
              <div className="rounded-card border border-line bg-raise p-4" role="status">
                <div className="text-section font-semibold">Not enough history yet</div>
                <p className="mt-1 text-muted">
                  {table.t.short} {client || mode ? 'Try all clients and all modes.' : sandbox ? 'Add practice history to try the bench now.' : 'It fills in as your shipments are delivered.'}
                </p>
              </div>
            ) : (
              <p>
                There is enough to learn from: at least {MIN_ROWS} finished shipments, with {MIN_EACH} or more late and as many on time.
              </p>
            )}
            <div className="stat-row mt-4 overflow-hidden rounded-card border border-line bg-raise">
              <Stat label="Shipments to learn from" value={table.t.rows.length.toLocaleString('en-IN')} sub={table.t.finished > table.t.rows.length ? `of ${table.t.finished.toLocaleString('en-IN')} finished` : 'delivered, or past their limit'} />
              <Stat label="Of those, late" value={table.t.rows.length ? RISK_FOUND.format(table.t.late / table.t.rows.length) : '—'} sub={`${table.t.late} shipments, by the on-time rule`} />
              <Stat label="Period" value={table.t.rows.length ? `${Math.max(1, Math.round((table.t.rows[table.t.rows.length - 1].at - table.t.rows[0].at) / 864e5))} days` : '—'} sub={table.t.rows.length ? `${day(table.t.rows[0].at)} to ${day(table.t.rows[table.t.rows.length - 1].at)}` : 'nothing finished yet'} />
              <Stat label="To predict now" value={table.t.open.length} sub={`due within ${ahead(lead)}, not late yet`} />
            </div>
            <h2 className="mt-5 text-section font-semibold">What the model may look at</h2>
            <p className="mt-0.5 text-muted">Each past shipment is looked at once, at a moment within {ahead(lead)} of its planned delivery while it was still open, using only what was known then.</p>
            <ul className="mt-2 grid max-w-[760px] gap-x-6 gap-y-1 sm:grid-cols-2">
              {RISK_INPUTS.map((i) => (
                <li key={i.id}>{i.label}</li>
              ))}
            </ul>
            <Foot>
              {!table.t.short && (
                <Btn kind="solid" onClick={() => setStep(2)}>
                  Use this data
                </Btn>
              )}
              {sandbox && (
                <Btn kind={table.t.short ? 'solid' : 'line'} disabled={busy !== null || !k.canWrite || !k.canSimulate} onClick={practice}>
                  {busy === 'practice' ? 'Adding practice history…' : `Add ${PRACTICE_N} practice shipments over 6 months`}
                </Btn>
              )}
            </Foot>
          </>
        )}

        {step === 2 && table && (
          <>
            <p>
              The oldest 70% of these {ships_(table.t.rows.length)} teach the model. The newest 30% are held back to test it.
            </p>
            <Intro className="mt-2 text-muted" more={<>{mlEngine().label}. It tries three sizes of tree on the older shipments and keeps the one that ranks best. The same data gives the same answer each time. A shipment whose outcome was not yet known when the test period starts is left out of the teaching part.</>}>
              Training runs in the background on this computer and takes a few seconds.
            </Intro>
            <Foot>
              <Btn kind="solid" disabled={busy !== null} onClick={train}>
                {busy === 'train' ? 'Training…' : 'Train the model'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result out={out} open={open} lead={lead} onOpen={ui.select} onCheck={() => setStep(4)} />}
        {step === 4 && out && <PastCheck c={out.check} lead={lead} />}
        {note && (
          <p role="status" className="mt-4 text-muted">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

type OpenScored = RiskTable['open'][number] & { score: number; band: Band };

const DIFFERENCE: Record<Verdict, string> = { better: 'Clearly better', worse: 'Clearly worse', changed: 'Different', unclear: 'No clear difference', few: 'Too few to say', untested: 'Not tested' };
/** One line on whether the model earned its place, the same on the result and the past check. */
function verdict(c: RiskCheck): string {
  if (c.change.verdict === 'better') return 'The model finds late shipments clearly better than ranking them by the delay already showing.';
  if (c.change.verdict === 'worse') return 'The model did worse than simply ranking shipments by the delay already showing. Use that instead.';
  if (c.change.verdict === 'few') return 'Too few shipments were held back to say whether the model beats ranking them by the delay already showing.';
  return 'The model does about as well as ranking shipments by the delay already showing, so that simpler rule is just as good here.';
}

function Result({ out, open, lead, onOpen, onCheck }: { out: Trained; open: OpenScored[]; lead: number; onOpen: (id: string) => void; onCheck: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? open : open.slice(0, FIRST);
  const drivers = out.fit.drivers.filter((d) => d.weight >= 0.03).slice(0, 5);
  const lane = (sid: string) => {
    const s = out.ships.get(sid);
    return s ? DIMENSION.lane.label(`${s.plan.origin}>${s.plan.destination}`) : '';
  };
  const band = (b: Band) => out.check.bands.find((x) => x.id === b)!;
  return (
    <>
      <p className={cx(out.check.change.verdict !== 'better' && 'text-amber')}>
        {verdict(out.check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      {open.length > 0 ? (
        <div className="scroll-x mt-4">
          <table className="w-full min-w-[640px]" aria-label="Shipments by risk of being late">
            <thead>
              <tr className="border-b border-line text-left text-small text-muted">
                <th className="py-1.5 font-medium">Risk</th>
                <th className="font-medium">Shipment</th>
                <th className="font-medium">Lane</th>
                <th className="font-medium">Due</th>
                <th className="font-medium">What stands out</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => (
                <tr key={o.sid} className="border-b border-line2 align-baseline">
                  <td className="py-1.5 pr-3">
                    <span className={cx('rounded-label px-1.5 py-px text-label font-semibold', BAND_STYLE[o.band])}>{band(o.band).label}</span>
                  </td>
                  <td className="pr-3">
                    <button type="button" className="tnum whitespace-nowrap font-medium hover:underline" onClick={() => onOpen(o.sid)}>
                      {o.ref}
                    </button>
                  </td>
                  <td className="pr-3">{lane(o.sid)}</td>
                  <td className="tnum whitespace-nowrap pr-3">{day(o.dueAt)}</td>
                  <td className="text-muted">{o.band === 'low' ? '' : cap(reasons(out.table, out.fit, o.x).join(', and ') || 'no single thing')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {open.length > FIRST && (
            <Btn className="mt-1" onClick={() => setAll(!all)}>
              {all ? `Show the ${FIRST} riskiest` : `Show all ${open.length}`}
            </Btn>
          )}
        </div>
      ) : (
        <p className="mt-3 text-muted">There is nothing to score just now. The past check still shows how well it would have done.</p>
      )}
      <p className="mt-2 text-small text-muted">
        In the past check, {out.check.bands.filter((b) => b.n > 0).map((b) => `${b.late} of ${b.n} shipments ranked ${b.label.toLowerCase()} were late`).join('; ')}. An estimate, made up to {ahead(lead)} before delivery is due.
      </p>

      <SectionHead className="mt-3 !px-0" title="What drives it" note="Share of the model’s ranking that rests on each" />
      {drivers.length ? (
        <ul className="grid max-w-[860px] gap-2" aria-label="What drives the prediction">
          {drivers.map((d) => {
            const i = RISK_INPUTS[d.input];
            return (
              <li key={i.id} className="grid grid-cols-[minmax(0,1fr)_48px] items-center gap-x-4 gap-y-0.5 sm:grid-cols-[210px_minmax(0,160px)_48px_minmax(0,1fr)]">
                <span className="font-medium">{i.label}</span>
                <span className="h-3.5 rounded-label bg-sel max-sm:hidden">
                  <span className="block h-full rounded-label" style={{ width: `${d.weight * 100}%`, background: BAR_MODEL }} />
                </span>
                <span className="tnum text-right">{Math.round(d.weight * 100)}%</span>
                <span className="text-muted max-sm:col-span-2">{d.sign ? `More often late when ${d.sign > 0 ? i.more : i.less}` : 'No simple direction'}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted">Nothing stood out: no single input moved the ranking.</p>
      )}
      <p className="mt-2 text-small text-muted">A driver goes with lateness in your history. It is not proof that it causes it.</p>
    </>
  );
}

function PastCheck({ c, lead }: { c: RiskCheck; lead: number }) {
  return (
    <>
      <p>
        The model was tested on {ships_(c.tested)} it had not learned from, looked at within {ahead(lead)} of delivery being due, {day(c.from)} to {day(c.to)}. {c.testedLate} of them were late.
      </p>
      <h2 className="mt-4 text-section font-semibold">
        Checking the riskiest fifth
        <Def name={RISK_FOUND.name} text={RISK_FOUND.definition} />
      </h2>
      <div className="mt-2 grid max-w-[760px] gap-2">
        <Share label="Ranked by the model" late={c.model.late} n={c.model.n} colour={BAR_MODEL} />
        <Share label="Ranked by the delay showing" late={c.simple.late} n={c.simple.n} colour={BAR_SIMPLE} />
      </div>
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <h2 className="mt-5 text-section font-semibold">Did the risk levels mean anything?</h2>
      <div className="scroll-x mt-1">
        <table className="w-full max-w-[760px]" aria-label="How often each risk level was late">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="py-1.5 font-medium">Risk level</th>
              <th className="text-right font-medium">Shipments</th>
              <th className="text-right font-medium">Late</th>
              <th className="pl-4 font-medium">Share late, with its likely range</th>
            </tr>
          </thead>
          <tbody>
            {c.bands.map((b) => (
              <tr key={b.id} className="tnum border-b border-line2">
                <td className="py-1.5">{b.label}</td>
                <td className="text-right">{b.n}</td>
                <td className="text-right">{b.late}</td>
                <td className="pl-4">{rateText(b.late, b.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
