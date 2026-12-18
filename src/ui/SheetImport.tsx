// Orders, rate cards and carrier scorecards from a spreadsheet (#317): choose what the file holds, check the
// column mapping, see every row's problems, then write the rows that pass through the paths that already exist.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { guessMapping, missingFields, readOrders, readRateCards, readScorecards, sampleOrderRows, sampleRateRows, sampleScoreRows, SHEET_KINDS, toRecords, type SheetKind, type SheetMapping } from '@/kernel/sheets';
import { CLIENT, LOC, PARTIES, PARTY } from '@/kernel/ref';
import { PROFILES } from '@/kernel/sim';
import { fmtMoney, sampleOrders } from '@/kernel/orders';
import { hash } from '@/kernel/ids';
import { Btn, cx } from './bits';
import { day } from './format';
import { readFileRows, rowsToFile } from './xlsx';

const KINDS: SheetKind[] = ['orders', 'rates', 'scores'];
const sel = 'h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';

export function SheetImport() {
  const k = useKernel();
  const [kind, setKind] = useState<SheetKind>('orders');
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [map, setMap] = useState<SheetMapping>({});
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = useMemo(() => (file ? toRecords(file.rows).headers.filter(Boolean) : []), [file]);
  const choose = (k2: SheetKind, f = file) => {
    setKind(k2);
    setMap(f ? guessMapping(toRecords(f.rows).headers, k2) : {});
    setMsg(null);
  };
  const open = async (f: File) => {
    setErr(null);
    setMsg(null);
    try {
      const rows = await readFileRows(f, true);
      const next = { name: f.name, rows };
      setFile(next);
      setMap(guessMapping(toRecords(rows).headers, kind));
    } catch {
      setErr('That file couldn’t be read. Use Excel (.xlsx) or CSV.');
    }
  };
  const sample = async () => {
    const now = Date.now();
    const seed = Math.floor(Math.random() * 1e6);
    if (kind === 'orders') return open(await rowsToFile(sampleOrderRows(sampleOrders(4, now, seed)), 'sample-orders.xlsx'));
    if (kind === 'rates') {
      const lanes = PROFILES.flatMap((p) => p.legs).map((l, i) => {
        const ps = PARTIES.filter((x) => x.kind === l.mode);
        return { partyId: ps[i % ps.length].id, from: l.from, to: l.to, mode: l.mode };
      });
      return open(await rowsToFile(sampleRateRows(lanes, seed), 'sample-rate-card.xlsx'));
    }
    return open(await rowsToFile(sampleScoreRows(PARTIES.filter((p) => p.kind !== 'warehouse').map((p) => p.id), now, seed), 'sample-carrier-scorecard.xlsx'));
  };

  const result = useMemo(() => {
    if (!file) return null;
    if (kind === 'orders') return { kind, ...readOrders(file.rows, map, k.orders) } as const;
    if (kind === 'rates') return { kind, ...readRateCards(file.rows, map, k.rateCards, Date.now(), `Spreadsheet: ${file.name}`) } as const;
    return { kind, ...readScorecards(file.rows, map, file.name) } as const;
  }, [file, kind, map, k.orders, k.rateCards]);
  const ready = !result ? 0 : result.kind === 'orders' ? result.orders.length : result.kind === 'rates' ? result.cards.length : result.scores.length;
  const missing = missingFields(map, kind);
  const allowed = kind === 'rates' ? k.can('RATECARD_PUBLISHED') : kind === 'orders' ? k.can('ORDER_CREATED') : k.can('CARRIER_SCORECARD_IMPORTED');

  const write = async () => {
    if (!result || !file) return;
    setBusy(true);
    setErr(null);
    try {
      if (result.kind === 'orders') {
        await k.createOrders(result.orders, 'csv');
        setMsg(`${result.orders.length} orders created from ${file.name}.`);
      } else if (result.kind === 'rates') {
        await k.publishCards(result.cards);
        setMsg(`${result.cards.length} rate cards published from ${file.name}.`);
      } else {
        for (const s of result.scores) await k.record({ type: 'CARRIER_SCORECARD_IMPORTED', score: s }, 'scorecard', `${s.id}:${hash(JSON.stringify(s))}`);
        setMsg(`${result.scores.length} carrier scorecards recorded from ${file.name}. Carriers shows them beside the OS’s own scores.`);
      }
      setFile(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Nothing was written.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scroll-y h-full">
      <section className="space-y-3 border-b border-line bg-bg p-5" aria-label="Spreadsheet import">
        <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="What the file holds">
          {KINDS.map((x) => (
            <button key={x} role="radio" aria-checked={kind === x} onClick={() => choose(x)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', kind === x ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {SHEET_KINDS[x].label}
            </button>
          ))}
        </div>
        <p className="max-w-3xl text-[12.5px] text-muted">
          {kind === 'orders' && 'One row per order line; rows with the same PO become one order. Orders are created as if typed in, and land in Orders for planning.'}
          {kind === 'rates' && 'One row per carrier, lane and equipment. Each lane becomes the next version of its rate card; other charges and free time on the current card are kept. Publishing rate cards needs an admin.'}
          {kind === 'scores' && 'The carrier’s own figures for a period. They are kept beside the scores the OS works out from delivered legs, invoices and tenders, and never mixed into them.'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            Choose a spreadsheet
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Spreadsheet file" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
          </label>
          {k.canSimulate && <Btn onClick={sample}>Try a sample file</Btn>}
          {file && <span className="text-[12.5px] text-muted">{file.name} · {toRecords(file.rows).records.length} rows</span>}
        </div>
        {k.canSimulate && <p className="text-[12px] text-amber">Practice workspace: sample files hold made-up orders, rates and scores.</p>}
        {err && <p className="text-[12.5px] text-red">{err}</p>}
        {msg && <p className="text-[12.5px] text-ok" role="status">{msg}</p>}
      </section>

      {file && result && (
        <>
          <section className="border-b border-line bg-bg p-5" aria-label="Column mapping">
            <h3 className="mb-2 text-[13px] font-semibold">Columns</h3>
            <div className="grid max-w-4xl gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
              {SHEET_KINDS[kind].fields.map((f) => (
                <label key={f.key} className="text-[12px]">
                  <span className={cx(f.required && !map[f.key] && 'text-red')}>
                    {f.label}
                    {f.required ? '' : ' (optional)'}
                  </span>
                  <select className={sel} value={map[f.key] ?? ''} onChange={(e) => setMap({ ...map, [f.key]: e.target.value })} aria-label={`Column for ${f.label}`}>
                    <option value="">Not in the file</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  {f.hint && <span className="text-[11px] text-faint">{f.hint}</span>}
                </label>
              ))}
            </div>
            {missing.length > 0 && <p className="mt-2 text-[12.5px] text-red">Choose a column for {missing.join(', ')}.</p>}
          </section>

          <section className="border-b border-line bg-bg p-5" aria-label="Check">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] font-semibold">
                {ready} {kind === 'orders' ? 'orders' : kind === 'rates' ? 'rate cards' : 'scorecards'} ready from {result.rows} rows
              </span>
              <span className={cx('text-[12.5px]', result.errors.length ? 'text-red' : 'text-muted')}>{result.errors.length ? `${result.errors.length} problems; those rows are left out` : 'no problems found'}</span>
              <Btn kind="solid" disabled={!ready || busy || !allowed || !k.canWrite} onClick={write} title={allowed ? undefined : 'Your role cannot write these'}>
                {kind === 'orders' ? `Create ${ready} orders` : kind === 'rates' ? `Publish ${ready} rate cards` : `Record ${ready} scorecards`}
              </Btn>
              {!allowed && <span className="text-[12px] text-muted">Needs an admin.</span>}
            </div>
            {result.errors.length > 0 && (
              <table className="mt-2 w-full max-w-3xl text-[12.5px]" aria-label="Problems by row">
                <thead className="text-left text-[11.5px] text-muted">
                  <tr className="border-b border-line">
                    <th className="w-16 py-1 font-normal">Row</th>
                    <th className="font-normal">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {result.errors.map((e, i) => (
                    <tr key={i} className="border-b border-line2">
                      <td className="tnum py-1">{e.row}</td>
                      <td className="text-red">{e.msg}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {ready > 0 && (
            <section className="bg-bg p-5" aria-label="To be written">
              <h3 className="mb-2 text-[13px] font-semibold">What will be written</h3>
              <table className="w-full max-w-5xl text-[12.5px]">
                <tbody>
                  {result.kind === 'orders' &&
                    result.orders.slice(0, 30).map((o) => (
                      <tr key={o.id} className="tnum border-b border-line2">
                        <td className="mono py-1">{o.ref}</td>
                        <td>{CLIENT[o.clientId]?.short}</td>
                        <td>{LOC[o.origin]?.name} → {LOC[o.destination]?.name}</td>
                        <td>ready {day(o.readyAt)}</td>
                        <td>{o.lines.length} lines</td>
                        <td className="text-right">{o.weightKg.toLocaleString('en-IN')} kg</td>
                        <td className="text-right">{o.volumeCbm} cbm</td>
                      </tr>
                    ))}
                  {result.kind === 'rates' &&
                    result.cards.slice(0, 30).map((c) => (
                      <tr key={c.id} className="tnum border-b border-line2">
                        <td className="py-1">{PARTY[c.partyId]?.name}</td>
                        <td>{LOC[c.from]?.name} → {LOC[c.to]?.name}</td>
                        <td>{Object.entries(c.base).map(([eq, v]) => `${fmtMoney(v, c.ccy)} per ${c.basis}${eq === '*' ? '' : ` (${eq})`}`).join(', ')}</td>
                        <td>
                          version {c.version}
                          {result.kept[c.id] && <span className="text-muted"> · kept from the current card: {result.kept[c.id].map((x) => (x === '*' ? 'any equipment' : x)).join(', ')}</span>}
                        </td>
                        <td>{day(c.validFrom)} to {day(c.validTo)}</td>
                      </tr>
                    ))}
                  {result.kind === 'scores' &&
                    result.scores.slice(0, 30).map((s) => (
                      <tr key={s.id} className="tnum border-b border-line2">
                        <td className="py-1">{PARTY[s.partyId]?.name}</td>
                        <td>{day(s.from)} to {day(s.to)}</td>
                        <td>on time {s.onTimePct ?? '–'}%</td>
                        <td>invoices {s.invoicePct ?? '–'}%</td>
                        <td>tenders {s.tenderPct ?? '–'}%</td>
                        <td>{s.shipments != null ? `${s.shipments} shipments` : ''}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}
