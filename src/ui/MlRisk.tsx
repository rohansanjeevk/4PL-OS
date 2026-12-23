// The ML bench's first question, late shipment risk (#936). The data and the scoring are kernel/mlrisk.ts; training is
// behind the seam in kernel/mlengine.ts. Nothing here changes another figure in the OS or acts on a shipment.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { mlEngine } from '@/kernel/mlengine';
import { DIMENSION, RISK_FOUND, rateText } from '@/kernel/metrics';
import { buildRisk, DEFAULT_LEAD_D, judgeRisk, LEADS_D, MIN_EACH, MIN_ROWS, rankOpen, requiredDates, RISK_INPUTS, riskJob, standsOut, type Band, type RankedOpen, type RiskCheck, type RiskTable } from '@/kernel/mlrisk';
import { riskRun } from '@/kernel/mlwatch';
import type { RiskFit } from '@/kernel/work/mlforest';
import type { Mode, ShipmentState } from '@/kernel/types';
import { CLIENTS, MODE_LABEL } from '@/kernel/ref';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { KeepWatch } from './MlWatches';
import { useUi } from './Shell';
import { BAR_MODEL, BAR_SIMPLE, cap, DIFFERENCE, FIELD, Foot, ML_SEED, Questions, ships_, Steps, usePractice, type Asked } from './mlbits';

const FIRST = 10; // rows in view before "Show all"
const STEPS = ['Question', 'Your data', 'Train', 'Result', 'Past check'] as const;
const BAND_STYLE: Record<Band, string> = { high: 'bg-redbg text-red', medium: 'bg-amberbg text-amber', low: 'bg-sel text-muted' };
const ahead = (d: number) => (d === 1 ? '1 day' : d === 7 ? 'a week' : `${d} days`);

interface Trained {
  table: RiskTable;
  fit: RiskFit;
  check: RiskCheck;
  ships: Map<string, ShipmentState>;
}

/** A share as a bar, with its count beside it. */
function Share({ label, used, late, n, colour }: { label: string; used: boolean; late: number; n: number; colour: string }) {
  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[250px_minmax(0,1fr)_110px] sm:items-center" title={rateText(late, n)}>
      <span>
        {label}
        {used && <span className="text-muted"> (used)</span>}
      </span>
      <span className="h-3.5 rounded-label bg-sel">
        <span className="block h-full rounded-label" style={{ width: `${n ? (late / n) * 100 : 0}%`, background: colour }} />
      </span>
      <span className="tnum sm:text-right">
        <b>{late}</b> of {n} late
      </span>
    </div>
  );
}

export function MlRisk({ ships, watches, start, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const ui = useUi();
  const sandbox = k.workspace === 'sandbox';
  const was = start?.q === 'risk' ? start : undefined;
  const [step, setStep] = useState(0);
  const [lead, setLead] = useState<number>(was?.lead ?? DEFAULT_LEAD_D);
  const [client, setClient] = useState(was?.client ?? '');
  const [mode, setMode] = useState(was?.mode ?? '');
  const [table, setTable] = useState<{ t: RiskTable; ships: Map<string, ShipmentState> } | null>(null);
  const [out, setOut] = useState<Trained | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const required = useMemo(() => requiredDates(k.loads.values(), k.orders), [k.loads, k.orders]);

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
  const practice = usePractice(k, setNote, () => setTable(null));
  const look = () => {
    setTable(build());
    setOut(null);
    setNote(null);
    setStep(1);
  };
  const train = async () => {
    if (!table) return;
    setBusy(true);
    setNote(null);
    try {
      const fit = await mlEngine().risk(riskJob(table.t, ML_SEED.risk));
      setOut({ table: table.t, ships: table.ships, fit, check: judgeRisk(table.t, fit, table.ships) });
      setStep(3);
    } catch (e) {
      setNote(`Training stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(false);
    }
  };

  const open = useMemo(() => (out ? rankOpen(out.table, out.fit, out.check) : []), [out]);
  const high = open.filter((o) => o.band === 'high').length;
  const headline =
    step < 3 || !out
      ? 'Which shipments are likely to arrive late?'
      : step === 4
        ? `Of the ${out.check[out.check.used].n} ranked riskiest, ${out.check[out.check.used].late} were late`
        : open.length
          ? `${high} of ${ships_(open.length)} due within ${ahead(lead)} ${high === 1 ? 'is' : 'are'} at high risk of being late`
          : `No shipment on time so far is due within ${ahead(lead)}`;
  const reach = out ? 4 : table && !table.t.short ? 2 : table ? 1 : 0;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={sandbox ? <span className="text-amber">Practice data: these shipments are simulated.</span> : 'Trained on this team’s own shipments. A prediction is an estimate.'} />
      <Steps steps={STEPS} at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            {watches}
            <Intro more={<>The bench looks at shipments that have finished, as they stood some days before their planned delivery, and learns what the late ones had in common. The newest ones are held back, so you can see how it would have done. The list uses the trained model only when it was clearly better there than ranking by the delay already showing. It changes no other figure in the app and contacts nobody.</>}>
              Train a prediction on your own history in five short steps. The settings are already chosen; change them only if you want to. The date, client and mode filters above do not apply here.
            </Intro>
            <Questions {...asked} />
            <div className="mt-4 grid max-w-[760px] gap-4 sm:grid-cols-3">
              <label className="grid gap-1">
                <span className="font-medium">How far ahead</span>
                <select className={FIELD} value={lead} onChange={(e) => change(() => setLead(Number(e.target.value)))}>
                  {LEADS_D.map((d) => (
                    <option key={d} value={d}>
                      Up to {ahead(d)} before delivery is due
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="font-medium">For which client</span>
                <select className={FIELD} value={client} onChange={(e) => change(() => setClient(e.target.value))}>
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
                <select className={FIELD} value={mode} onChange={(e) => change(() => setMode(e.target.value))}>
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
              {practice.button(!!table.t.short, busy)}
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
              <Btn kind="solid" disabled={busy} onClick={train}>
                {busy ? 'Training…' : 'Train the model'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result out={out} open={open} lead={lead} onOpen={ui.select} onCheck={() => setStep(4)} />}
        {step === 4 && out && <PastCheck c={out.check} lead={lead} />}
        {step >= 3 && out && <KeepWatch recipe={{ q: 'risk', lead, client: client || undefined, mode: mode || undefined }} run={riskRun(out.table, out.fit, out.check)} />}
        {note && (
          <p role="status" className="mt-4 text-muted">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** One line on which way is used and why, the same on the result and the past check. */
function verdict(c: RiskCheck): string {
  const v = c.change.verdict;
  if (v === 'better') return 'The trained model found clearly more late shipments than ranking by the delay already showing, so the list uses the model.';
  if (v === 'worse') return 'Ranking by the delay already showing found clearly more late shipments than the trained model, so the list uses that.';
  if (v === 'few') return 'Too few shipments were held back to say whether the trained model beats ranking by the delay already showing, so the list uses the simpler ranking.';
  return 'The trained model was not clearly better than ranking by the delay already showing, so the list uses the simpler ranking.';
}

function Result({ out, open, lead, onOpen, onCheck }: { out: Trained; open: RankedOpen[]; lead: number; onOpen: (id: string) => void; onCheck: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? open : open.slice(0, FIRST);
  const drivers = out.fit.drivers.filter((d) => d.weight >= 0.03).slice(0, 5);
  const lane = (sid: string) => {
    const s = out.ships.get(sid);
    return s ? DIMENSION.lane.label(`${s.plan.origin}>${s.plan.destination}`) : '';
  };
  const levels = out.check.levels[out.check.used];
  const band = (b: Band) => levels.find((x) => x.id === b)!;
  const byModel = out.check.used === 'model';
  return (
    <>
      <p data-testid="ml-used">
        <b>Ranked by {byModel ? 'the trained model' : 'the delay already showing'}.</b> {verdict(out.check)}{' '}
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
                  <td className="text-muted">{o.band === 'low' ? '' : cap(standsOut(out.table, out.fit, out.check, o).join('; ') || 'no single thing')}</td>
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
        In the past check, {levels.filter((b) => b.n > 0).map((b) => `${b.late} of ${b.n} shipments ranked ${b.label.toLowerCase()} were late`).join('; ')}. An estimate, made up to {ahead(lead)} before delivery is due.
      </p>

      <SectionHead className="mt-3 !px-0" title={byModel ? 'What drives it' : 'What the trained model leaned on'} note={byModel ? 'Share of the model’s ranking that rests on each' : 'The model does not rank the list above; this is what it learned from your history'} />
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
        Both ways were tested on {ships_(c.tested)} the model had not learned from, looked at within {ahead(lead)} of delivery being due, {day(c.from)} to {day(c.to)}. {c.testedLate} of them were late.
      </p>
      <h2 className="mt-4 text-section font-semibold">
        Checking the riskiest fifth
        <Def name={RISK_FOUND.name} text={RISK_FOUND.definition} />
      </h2>
      <div className="mt-2 grid max-w-[760px] gap-2">
        <Share label="Ranked by the trained model" used={c.used === 'model'} late={c.model.late} n={c.model.n} colour={BAR_MODEL} />
        <Share label="Ranked by the delay showing" used={c.used === 'simple'} late={c.simple.late} n={c.simple.n} colour={BAR_SIMPLE} />
      </div>
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <h2 className="mt-5 text-section font-semibold">Did the risk levels mean anything?</h2>
      <p className="mt-0.5 text-muted">{c.used === 'model' ? 'Levels set by the trained model, as in the list.' : 'Levels set by the delay already showing, as in the list.'}</p>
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
            {c.levels[c.used].map((b) => (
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
