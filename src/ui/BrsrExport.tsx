// The transport emissions export for a listed customer's value chain questionnaire (#502): one Indian financial
// year for the client chosen in the filter, or the whole book, as an Excel workbook or a printed page (save as PDF).
// The figures are the emissions report's own (kernel/brsr.ts); nothing here carries money.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useKernel } from '@/kernel/kernel';
import { brsrAnswers, brsrPack, brsrSheets, fyLabel, fyOf, FACTOR_KIND_LABEL } from '@/kernel/brsr';
import { MODE_LABEL } from '@/kernel/ref';
import { toWorkbook } from '@/kernel/sheets';
import type { ShipmentState } from '@/kernel/types';
import { Btn } from './bits';
import { loadXlsx, saveFile } from './xlsx';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const t = (kg: number) => (kg / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function BrsrExport({ clientId, ships }: { clientId: string; ships: ShipmentState[] }) {
  const k = useKernel();
  const current = fyOf(k.now);
  const [fy, setFy] = useState(current - 1);
  const [printing, setPrinting] = useState(false);
  const [busy, setBusy] = useState(false);
  const pack = useMemo(() => brsrPack(ships, clientId, fy), [ships, clientId, fy]);
  const simulated = k.workspace === 'sandbox';

  useEffect(() => {
    if (!printing) return;
    document.body.classList.add('print-sheet');
    const done = () => {
      document.body.classList.remove('print-sheet');
      window.removeEventListener('afterprint', done);
      setPrinting(false);
    };
    window.addEventListener('afterprint', done);
    const timer = setTimeout(() => {
      try {
        window.print();
      } catch {
        done();
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [printing]);

  const download = async () => {
    setBusy(true);
    try {
      const X = await loadXlsx();
      const specs = brsrSheets(pack, simulated);
      const now = Date.now();
      const wb = toWorkbook(X, specs[0], now);
      for (const s of specs.slice(1)) {
        const one = toWorkbook(X, s, now);
        X.utils.book_append_sheet(wb, one.Sheets[one.SheetNames[0]], one.SheetNames[0]);
      }
      const buf = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
      saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `transport-emissions-${slug(pack.scopeName)}-${slug(pack.label)}.xlsx`);
    } finally {
      setBusy(false);
    }
  };

  const years = [current, current - 1, current - 2, current - 3];
  const answers = brsrAnswers(pack);
  return (
    <div className="border-t border-line bg-bg px-4 py-3" data-testid="brsr-export">
      <h2 className="text-[14px] font-semibold">For a listed customer&apos;s value chain questionnaire (BRSR)</h2>
      <p className="mt-0.5 text-[12px] text-muted">
        Transport emissions for one financial year, {clientId ? `for ${pack.scopeName}` : 'for all freight in the book (choose a client in the filter for one client)'}, laid out as the questions are asked: totals with ranges, method and data quality. Estimates, not measured fuel.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="text-[12.5px]">
          Year{' '}
          <select aria-label="Financial year" className="rounded border border-line bg-white px-1.5 py-1 text-[12.5px]" value={fy} onChange={(e) => setFy(Number(e.target.value))}>
            {years.map((y) => (
              <option key={y} value={y}>
                {fyLabel(y)}
                {y === current ? ' (so far)' : ''}
              </option>
            ))}
          </select>
        </label>
        <Btn kind="line" disabled={busy} onClick={download}>
          {busy ? 'Preparing…' : 'Download for the questionnaire (Excel)'}
        </Btn>
        <Btn kind="line" onClick={() => setPrinting(true)} title="Opens the print dialog: choose Save as PDF to keep a file">
          Print or save as PDF
        </Btn>
        <span className="text-[12px] text-muted" data-testid="brsr-summary">
          {pack.report.shipments ? `${pack.report.shipments.toLocaleString('en-IN')} shipments, ${t(pack.report.total.kg)} t CO2e (likely ${t(pack.report.total.lo)} to ${t(pack.report.total.hi)} t)${pack.report.measured.kg > 0 ? `: ${t(pack.report.estimated.kg)} t estimated, ${t(pack.report.measured.kg)} t measured` : ', all estimated'}` : 'No deliveries in that year.'}
        </span>
      </div>
      {pack.placeholders && <p className="mt-1.5 text-[12px] text-muted">Some tonne-km rest on placeholder factors. Enter carrier figures or GLEC defaults before sending this to a customer.</p>}
      {simulated && <p className="mt-1 text-[12px] text-muted">Simulated shipments in the sandbox, not real figures.</p>}
      {printing &&
        createPortal(
          <div data-print-sheet className="hidden bg-white p-6 text-[12px] text-black print:block">
            <h1 className="text-[16px] font-semibold">Transport emissions, {pack.label}</h1>
            <p className="mb-3">
              {pack.scopeName}. Estimated on the ISO 14083 structure, each figure with an assumed range.
              {simulated ? ' Simulated figures from the sandbox, not real.' : ''}
            </p>
            <table className="w-full border-collapse">
              <tbody>
                {answers.map((a) => (
                  <tr key={a.question} className="border-b border-gray-300 align-top">
                    <th className="w-1/3 py-1 pr-3 text-left font-medium">{a.question}</th>
                    <td className="py-1">{a.answer}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pack.report.byMode.length > 0 && (
              <>
                <h2 className="mt-4 text-[13px] font-semibold">By mode</h2>
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-gray-400 text-left">
                      <th>Mode</th>
                      <th>Tonne-km</th>
                      <th>Estimated, t CO2e</th>
                      <th>Likely range, t</th>
                      {pack.report.measured.kg > 0 && <th>Measured, t CO2e</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {pack.report.byMode.map((m) => (
                      <tr key={m.mode} className="border-b border-gray-200">
                        <td>{MODE_LABEL[m.mode]}</td>
                        <td>{m.tkm.toLocaleString('en-IN')}</td>
                        <td>{t(m.estimated.kg)}</td>
                        <td>
                          {t(m.estimated.lo)} to {t(m.estimated.hi)}
                        </td>
                        {pack.report.measured.kg > 0 && <td>{m.measured.kg > 0 ? `${t(m.measured.kg)} (${t(m.measured.lo)} to ${t(m.measured.hi)})` : 'none'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <h2 className="mt-4 text-[13px] font-semibold">Data quality</h2>
            <ul>
              {pack.quality.map((q) => (
                <li key={q.kind}>
                  {FACTOR_KIND_LABEL[q.kind]}: {Math.round(q.share * 100)}% of tonne-km
                </li>
              ))}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
