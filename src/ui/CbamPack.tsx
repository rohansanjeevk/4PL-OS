import { Intro, PageHead } from './bits';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import {
  answerErrors, answerEvent, buildCbamPack, CBAM_UNITS, cbamPackCsv, cbamPackMarkdown, filterPackRows, lineErrors, lineEvent,
  projectCbam, quarterPeriod, yearPeriod, type CbamAnswer, type CbamLine, type CbamRowQueue, type CbamUnit,
} from '@/kernel/cbam';

// CBAM data pack (#513, first slice): goods lines per export shipment, the producing installation's emissions
// answer typed in from what the producer sent (collecting by link is the next slice), and a per-importer pack
// for a calendar quarter or year. Embedded emissions are production emissions, never transport; defaults stay
// marked; nothing is shown as verified unless the answer records who verified it and when.
const field = 'block w-full rounded border border-line bg-bg px-2 py-1 text-ink';
const btn = 'rounded-[4px] border border-line px-2.5 py-1 text-[12.5px] hover:bg-hover disabled:opacity-40';
const id = (p: string) => `${p}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function CbamPack() {
  const k = useKernel();
  const state = useMemo(() => projectCbam(k.events), [k.events]);
  const simulated = k.workspace === 'sandbox';
  const [message, setMessage] = useState('');
  const importers = useMemo(() => [...new Set(state.lines.map((l) => l.importer))].sort(), [state.lines]);
  const [importer, setImporter] = useState('');
  const chosen = importer || importers[0] || '';
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [quarter, setQuarter] = useState<'year' | '1' | '2' | '3' | '4'>('year');
  const period = quarter === 'year' ? yearPeriod(year) : quarterPeriod(year, Number(quarter) as 1 | 2 | 3 | 4);
  const pack = useMemo(() => (chosen ? buildCbamPack(state, chosen, period, Date.now()) : null), [state, chosen, period.from, period.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const [queue, setQueue] = useState<CbamRowQueue>('all');
  const shown = pack ? filterPackRows(pack.rows, queue) : [];
  const canWrite = k.canWrite && k.can('CBAM_LINE_SET');

  const saveLine = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const line: CbamLine = {
      id: id('cbamline'), shipmentRef: get('shipmentRef'), importer: get('importer'), cnCode: get('cnCode'),
      quantity: Number(get('quantity')), unit: get('unit') as CbamUnit, originCountry: get('originCountry'),
      installationId: get('installationId'), installationName: get('installationName'), exportDate: get('exportDate'),
      source: get('source'), ...(simulated ? { simulated: true } : {}),
    };
    const errs = lineErrors(line);
    if (errs.length) { setMessage(errs.join(' ')); return; }
    await k.record({ ...lineEvent(line) } as Record<string, unknown> & { type: string }, 'cbam', `${line.id}:${Date.now()}`);
    setImporter(line.importer);
    setMessage('Goods line saved.');
    form.reset();
  };
  const saveAnswer = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const verified = get('verification') === 'verified';
    const answer: CbamAnswer = {
      id: id('cbamans'), installationId: get('installationId'), cnCode: get('cnCode') || undefined,
      periodFrom: get('periodFrom'), periodTo: get('periodTo'),
      directTco2ePerUnit: Number(get('direct')),
      indirectTco2ePerUnit: get('indirect') ? Number(get('indirect')) : undefined,
      unit: get('unit') as CbamUnit, basis: get('basis') as CbamAnswer['basis'],
      method: get('method'), source: get('source'),
      verification: verified ? { status: 'verified', verifier: get('verifier'), verifiedOn: get('verifiedOn') } : { status: 'not-verified' },
      ...(simulated ? { simulated: true } : {}),
    };
    const errs = answerErrors(answer);
    if (errs.length) { setMessage(errs.join(' ')); return; }
    await k.record({ ...answerEvent(answer) } as Record<string, unknown> & { type: string }, 'cbam', `${answer.id}:${Date.now()}`);
    setMessage('Producer answer saved.');
    form.reset();
  };
  const remove = async (kind: 'line' | 'answer', rid: string) => {
    const e = kind === 'line' ? { type: 'CBAM_LINE_SET', lineId: rid, line: null } : { type: 'CBAM_ANSWER_SET', answerId: rid, answer: null };
    await k.record(e as Record<string, unknown> & { type: string }, 'cbam', `${rid}:rm:${Date.now()}`);
    setMessage('Removed.');
  };

  return (
    <div className="scroll-y h-full text-body">
      <PageHead
        title="CBAM data pack"
        sub={
          <>
            <Intro className="" more={<>For exporters whose EU importers ask for CBAM data: the goods line per export shipment, the producing installation&rsquo;s own emissions answer with its method, period and source, and a pack per importer for a calendar quarter or year. Embedded emissions are those of producing the goods, not of transporting them; no transport figure is included.</>}>
              For exporters whose EU importers ask for CBAM data: a pack per importer, for a quarter or a year. Default values stay marked as defaults, and a row is shown as verified only where the answer records who verified it and when.
            </Intro>
            {simulated && <div className="text-small text-amber">You are in the practice workspace, so anything saved here is marked simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      {message && <p className="mt-2" role="status">{message}</p>}

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <label>EU importer
          <select className={field} value={chosen} onChange={(e) => setImporter(e.target.value)}>
            {importers.length === 0 && <option value="">No goods lines yet</option>}
            {importers.map((i) => <option key={i} value={i}>{i}</option>)}
          </select>
        </label>
        <label>Year<input className={field} type="number" value={year} min={2020} max={2100} onChange={(e) => setYear(Number(e.target.value))} /></label>
        <label>Period
          <select className={field} value={quarter} onChange={(e) => setQuarter(e.target.value as typeof quarter)}>
            <option value="year">Whole year</option>
            <option value="1">Q1 (Jan to Mar)</option><option value="2">Q2 (Apr to Jun)</option>
            <option value="3">Q3 (Jul to Sep)</option><option value="4">Q4 (Oct to Dec)</option>
          </select>
        </label>
        {pack && pack.rows.length > 0 && <>
          <button className={btn} onClick={() => download(`cbam-${chosen.replace(/\W+/g, '-')}-${period.label.replace(/\W+/g, '-')}.csv`, cbamPackCsv(pack), 'text/csv')}>Download CSV</button>
          <button className={btn} onClick={() => download(`cbam-${chosen.replace(/\W+/g, '-')}-${period.label.replace(/\W+/g, '-')}.md`, cbamPackMarkdown(pack), 'text/markdown')}>Download pack (Markdown)</button>
        </>}
      </div>

      {pack && (pack.rows.length === 0
        ? <p className="mt-3 text-muted">No goods lines for {chosen} with an export date in {period.label}.</p>
        : <>
          <p className="mt-3">
            {pack.complete ? 'Complete: every line has a covering producer answer and no gaps.' : 'Not complete: see the gaps on each row.'}{' '}
            {pack.totals.lines} line(s): {pack.totals.actualLines} actual, {pack.totals.defaultLines} default, {pack.totals.missingLines} with no answer;{' '}
            {pack.totals.verifiedLines} verified, {pack.totals.notVerifiedLines} not verified.
            Embedded subtotal (actual): {Math.round(pack.totals.embeddedActualTco2e * 1000) / 1000} t CO2e;
            (default): {Math.round(pack.totals.embeddedDefaultTco2e * 1000) / 1000} t CO2e. The subtotals are not added together.
            {pack.simulated && ' Simulated figures are in this pack.'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="CBAM pack rows queue">
            {([
              ['attention', 'Needs attention', 'Queue: rows with gaps'],
              ['noanswer', 'No covering answer', 'Queue: rows lacking a producer reply'],
              ['default', 'Default values', 'Queue: rows on fallback figures'],
              ['notverified', 'Not verified', 'Queue: rows whose reply lacks verification'],
              ['nogaps', 'No gaps', 'Queue: complete rows'],
              ['all', 'All rows', 'Queue: every pack row'],
            ] as [CbamRowQueue, string, string][]).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={`min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px] ${queue === val ? 'bg-ink text-bg' : 'hover:bg-hover'}`}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="cbam-queue-count">
              {shown.length} of {pack.rows.length} shown
            </span>
          </div>
          {shown.length === 0 && <p className="mt-2 text-muted">No pack rows in this queue.</p>}
          {shown.length > 0 && (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="border-b border-line text-muted">
                {['Shipment', 'Export date', 'CN code', 'Quantity', 'Origin', 'Installation', 'Embedded (t CO2e)', 'Basis', 'Verification', 'Sources', 'Gaps'].map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}
              </tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.line.id} className="border-b border-line2 align-top">
                    <td className="px-2 py-1">{r.line.shipmentRef}</td>
                    <td className="px-2 py-1">{r.line.exportDate}</td>
                    <td className="px-2 py-1">{r.line.cnCode}</td>
                    <td className="px-2 py-1">{r.line.quantity} {r.line.unit}</td>
                    <td className="px-2 py-1">{r.line.originCountry}</td>
                    <td className="px-2 py-1">{r.line.installationName}</td>
                    <td className="px-2 py-1">{r.embeddedTco2e == null ? 'not given' : Math.round(r.embeddedTco2e * 1000) / 1000}</td>
                    <td className="px-2 py-1">{r.basis ?? 'no answer'}</td>
                    <td className="px-2 py-1">{r.verification}</td>
                    <td className="px-2 py-1">{r.line.source}{r.answer ? `; ${r.answer.source} (method: ${r.answer.method}; period ${r.answer.periodFrom} to ${r.answer.periodTo})` : ''}</td>
                    <td className="px-2 py-1">{r.gaps.join(' ') || 'none'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>)}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section>
          <h2 className="text-section font-semibold">Goods lines · {state.lines.length}</h2>
          {state.lines.map((l) => (
            <p key={l.id} className="flex flex-wrap justify-between gap-2 border-t border-line2 py-1">
              <span>{l.shipmentRef} · {l.importer} · CN {l.cnCode} · {l.quantity} {l.unit} · {l.originCountry} · {l.installationName} ({l.installationId}) · {l.exportDate}{l.simulated ? ' · simulated' : ''}</span>
              {canWrite && <button className="underline" onClick={() => void remove('line', l.id)}>Remove</button>}
            </p>
          ))}
          {canWrite && (
            <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void saveLine(e.currentTarget); }}>
              <div className="grid gap-2 sm:grid-cols-2">
                <label>Shipment reference<input className={field} name="shipmentRef" required maxLength={80} /></label>
                <label>EU importer<input className={field} name="importer" required maxLength={120} /></label>
                <label>CN code (8 digits)<input className={field} name="cnCode" required maxLength={12} placeholder="72083900" /></label>
                <label>Quantity<input className={field} name="quantity" type="number" min="0" step="any" required /></label>
                <label>Unit<select className={field} name="unit">{CBAM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
                <label>Country of origin (2 letters)<input className={field} name="originCountry" required maxLength={2} placeholder="IN" /></label>
                <label>Installation id<input className={field} name="installationId" required maxLength={60} placeholder="plant-1" /></label>
                <label>Producing installation<input className={field} name="installationName" required maxLength={160} /></label>
                <label>Export date<input className={field} name="exportDate" type="date" required /></label>
                <label>Where these figures came from<input className={field} name="source" required maxLength={240} placeholder="Shipping bill number and date" /></label>
              </div>
              <button className={`${btn} mt-2`} type="submit">Save goods line</button>
            </form>
          )}
        </section>
        <section>
          <h2 className="text-section font-semibold">Producer answers · {state.answers.length}</h2>
          <p className="text-muted">Typed in from what the producer sent. Collecting answers by link is the next slice.</p>
          {state.answers.map((a) => (
            <p key={a.id} className="flex flex-wrap justify-between gap-2 border-t border-line2 py-1">
              <span>{a.installationId}{a.cnCode ? ` · CN ${a.cnCode}` : ' · all goods'} · {a.periodFrom} to {a.periodTo} · direct {a.directTco2ePerUnit} t CO2e/{a.unit}
                {a.indirectTco2ePerUnit != null ? ` · indirect ${a.indirectTco2ePerUnit}` : ''} · {a.basis} · {a.verification.status === 'verified' ? `verified by ${a.verification.verifier}` : 'not verified'}{a.simulated ? ' · simulated' : ''}</span>
              {canWrite && <button className="underline" onClick={() => void remove('answer', a.id)}>Remove</button>}
            </p>
          ))}
          {canWrite && (
            <form className="mt-3" onSubmit={(e) => { e.preventDefault(); void saveAnswer(e.currentTarget); }}>
              <div className="grid gap-2 sm:grid-cols-2">
                <label>Installation id<input className={field} name="installationId" required maxLength={60} placeholder="plant-1" /></label>
                <label>CN code covered (blank = all goods)<input className={field} name="cnCode" maxLength={12} /></label>
                <label>Period from<input className={field} name="periodFrom" type="date" required /></label>
                <label>Period to<input className={field} name="periodTo" type="date" required /></label>
                <label>Direct emissions (t CO2e per unit)<input className={field} name="direct" type="number" min="0" step="any" required /></label>
                <label>Indirect emissions (t CO2e per unit, if given)<input className={field} name="indirect" type="number" min="0" step="any" /></label>
                <label>Per unit<select className={field} name="unit">{CBAM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select></label>
                <label>Basis<select className={field} name="basis"><option value="actual">Actual figures</option><option value="default">Default values</option></select></label>
                <label>How the producer worked it out<input className={field} name="method" required maxLength={400} /></label>
                <label>Where the answer came from<input className={field} name="source" required maxLength={240} placeholder="Producer statement and date" /></label>
                <label>Verification<select className={field} name="verification"><option value="not-verified">Not verified</option><option value="verified">Verified</option></select></label>
                <label>Verified by (only if verified)<input className={field} name="verifier" maxLength={160} /></label>
                <label>Verified on<input className={field} name="verifiedOn" type="date" /></label>
              </div>
              <button className={`${btn} mt-2`} type="submit">Save producer answer</button>
            </form>
          )}
        </section>
      </div>
      </div>
    </div>
  );
}
