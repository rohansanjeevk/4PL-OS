// Orders, rate cards and carrier scorecards from a spreadsheet (#317), and clients, carriers and sites (#371,
// opened from Master data): choose what the file holds, check the column mapping, see every row's problems,
// then write the rows that pass through the paths that already exist.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { guessMapping, missingFields, readOrders, readRateCards, readScorecards, sampleOrderRows, sampleRateRows, sampleScoreRows, SHEET_KINDS, toRecords, type SheetKind, type SheetMapping } from '@/kernel/sheets';
import { CLIENT, CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, isBuiltin, type Client, type Location, type Party } from '@/kernel/ref';
import { readClients, readParties, readSites, refSheet, refTemplate, REF_HELP, sampleRefRows, type RefKind, type RefKnown, type RefRead } from '@/kernel/refsheets';
import { PROFILES } from '@/kernel/sim';
import { fmtMoney, sampleOrders } from '@/kernel/orders';
import { hash } from '@/kernel/ids';
import { Btn, cx } from './bits';
import { day } from './format';
import { downloadWorkbook, readFileRows, rowsToFile } from './xlsx';

const KINDS: SheetKind[] = ['orders', 'rates', 'scores'];
const sel = 'h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
const isRef = (x: SheetKind): x is RefKind => x === 'clients' || x === 'parties' || x === 'sites';
const REF_EVENT: Record<RefKind, string> = { clients: 'REF_CLIENT_SET', parties: 'REF_PARTY_SET', sites: 'REF_LOCATION_SET' };
const REF_NOUN: Record<RefKind, string> = { clients: 'clients', parties: 'carriers and warehouses', sites: 'sites' };
type AnyRef = Client | Party | Location;

/** `kinds` limits what the file may hold: Intake offers orders, rates and scores; Master data the reference sheets. */
export function SheetImport({ kinds = KINDS, initial }: { kinds?: SheetKind[]; initial?: SheetKind } = {}) {
  const k = useKernel();
  const [kind, setKind] = useState<SheetKind>(initial ?? kinds[0]);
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
    if (isRef(kind)) return open(await rowsToFile(sampleRefRows(kind, seed), `sample-${kind}.xlsx`));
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

  // the records on record, for matching a re-import: those offered in this workspace, and removed ones (a row restores them)
  const known = useMemo(() => {
    const removed = <T,>(l: (T & { removed?: boolean })[]) => l.filter((x) => x.removed) as T[];
    return {
      clients: { list: [...CLIENTS, ...removed<Client>(k.customRef.clients)], builtin: isBuiltin.client, taken: (id: string) => !!CLIENT[id] } as RefKnown<Client>,
      parties: { list: [...PARTIES, ...removed<Party>(k.customRef.parties)], builtin: isBuiltin.party, taken: (id: string) => !!PARTY[id] } as RefKnown<Party>,
      sites: { list: [...LOCATIONS, ...removed<Location>(k.customRef.locations)], builtin: isBuiltin.location, taken: (id: string) => !!LOC[id] } as RefKnown<Location>,
    };
  }, [k.customRef]);
  const result = useMemo(() => {
    if (!file) return null;
    switch (kind) {
      case 'orders':
        return { kind, ...readOrders(file.rows, map, k.orders) } as const;
      case 'rates':
        return { kind, ...readRateCards(file.rows, map, k.rateCards, Date.now(), `Spreadsheet: ${file.name}`) } as const;
      case 'scores':
        return { kind, ...readScorecards(file.rows, map, file.name) } as const;
      case 'clients':
        return { kind, ref: readClients(file.rows, map, known.clients) as RefRead<AnyRef> } as const;
      case 'parties':
        return { kind, ref: readParties(file.rows, map, known.parties) as RefRead<AnyRef> } as const;
      case 'sites':
        return { kind, ref: readSites(file.rows, map, known.sites) as RefRead<AnyRef> } as const;
    }
  }, [file, kind, map, k.orders, k.rateCards, known]);
  const refR = result && 'ref' in result ? result.ref : null;
  const check = !result ? null : refR ? { errors: refR.errors, rows: refR.rows } : 'errors' in result ? { errors: result.errors, rows: result.rows } : null;
  const ready = !result ? 0 : refR ? refR.write.length : result.kind === 'orders' ? result.orders.length : result.kind === 'rates' ? result.cards.length : result.kind === 'scores' ? result.scores.length : 0;
  const missing = missingFields(map, kind);
  const allowed = isRef(kind) ? k.can(REF_EVENT[kind]) : kind === 'rates' ? k.can('RATECARD_PUBLISHED') : kind === 'orders' ? k.can('ORDER_CREATED') : k.can('CARRIER_SCORECARD_IMPORTED');
  const noun = isRef(kind) ? REF_NOUN[kind] : kind === 'orders' ? 'orders' : kind === 'rates' ? 'rate cards' : 'scorecards';
  const action = isRef(kind) ? `Write ${ready} ${REF_NOUN[kind]}` : kind === 'orders' ? `Create ${ready} orders` : kind === 'rates' ? `Publish ${ready} rate cards` : `Record ${ready} scorecards`;

  const write = async () => {
    if (!result || !file) return;
    setBusy(true);
    setErr(null);
    try {
      if (refR) {
        const recs = refR.write.map((w) => w.rec);
        const label = `Spreadsheet: ${file.name}`;
        await k.importReference(result.kind === 'clients' ? { clients: recs as Client[] } : result.kind === 'parties' ? { parties: recs as Party[] } : { locations: recs as Location[] }, label);
        const c = refR.counts;
        setMsg(`From ${file.name}: ${c.added} added, ${c.changed} changed, ${c.unchanged} left alone.`);
      } else if (result.kind === 'orders') {
        await k.createOrders(result.orders, 'csv');
        setMsg(`${result.orders.length} orders created from ${file.name}.`);
      } else if (result.kind === 'rates') {
        await k.publishCards(result.cards);
        setMsg(`${result.cards.length} rate cards published from ${file.name}.`);
      } else if (result.kind === 'scores') {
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
          {kinds.map((x) => (
            <button key={x} role="radio" aria-checked={kind === x} onClick={() => choose(x)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', kind === x ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {SHEET_KINDS[x].label}
            </button>
          ))}
        </div>
        <p className="max-w-3xl text-[12.5px] text-muted">
          {kind === 'orders' && 'One row per order line; rows with the same PO become one order. Orders are created as if typed in, and land in Orders for planning.'}
          {kind === 'rates' && 'One row per carrier, lane and equipment. Each lane becomes the next version of its rate card; other charges and free time on the current card are kept. Publishing rate cards needs an admin.'}
          {kind === 'scores' && 'The carrier’s own figures for a period. They are kept beside the scores the OS works out from delivered legs, invoices and tenders, and never mixed into them.'}
          {isRef(kind) && `${REF_HELP[kind]} A row with the Id, code or name of a record already here updates it; rows that match exactly are left alone. Writing needs an admin.`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            Choose a spreadsheet
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Spreadsheet file" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
          </label>
          {k.canSimulate && <Btn onClick={sample}>Try a sample file</Btn>}
          {isRef(kind) && (
            <>
              <Btn kind="line" onClick={() => downloadWorkbook(refTemplate(kind))}>
                Download a blank template
              </Btn>
              <Btn kind="line" onClick={() => downloadWorkbook(refSheet(kind, kind === 'clients' ? CLIENTS : kind === 'parties' ? PARTIES : LOCATIONS, k.canSimulate))}>
                Export what is here
              </Btn>
            </>
          )}
          {file && <span className="text-[12.5px] text-muted">{file.name} · {toRecords(file.rows).records.length} rows</span>}
        </div>
        {k.canSimulate && <p className="text-[12px] text-amber">Practice workspace: sample files hold made-up {isRef(kind) ? 'records' : 'orders, rates and scores'}.</p>}
        {err && <p className="text-[12.5px] text-red">{err}</p>}
        {msg && <p className="text-[12.5px] text-ok" role="status">{msg}</p>}
      </section>

      {file && result && check && (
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
                {refR ? `${refR.counts.added} to add, ${refR.counts.changed} to change, ${refR.counts.unchanged} left alone, from ${check.rows} rows` : `${ready} ${noun} ready from ${check.rows} rows`}
              </span>
              <span className={cx('text-[12.5px]', check.errors.length ? 'text-red' : 'text-muted')}>{check.errors.length ? `${check.errors.length} problems; those rows are left out` : 'no problems found'}</span>
              <Btn kind="solid" disabled={!ready || busy || !allowed || !k.canWrite} onClick={write} title={allowed ? undefined : 'Your role cannot write these'}>
                {action}
              </Btn>
              {!allowed && <span className="text-[12px] text-muted">Needs an admin.</span>}
            </div>
            {check.errors.length > 0 && (
              <table className="mt-2 w-full max-w-3xl text-[12.5px]" aria-label="Problems by row">
                <thead className="text-left text-[11.5px] text-muted">
                  <tr className="border-b border-line">
                    <th className="w-16 py-1 font-normal">Row</th>
                    <th className="font-normal">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {check.errors.map((e, i) => (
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
                  {refR &&
                    refR.write.slice(0, 50).map((w) => (
                      <tr key={w.rec.id} className="border-b border-line2">
                        <td className="tnum w-16 py-1 text-muted">row {w.row}</td>
                        <td>{w.rec.name}</td>
                        <td className="mono text-[11.5px] text-faint">{w.rec.id}</td>
                        <td>{w.status === 'add' ? 'New' : `Changes: ${w.changes.join(', ').toLowerCase()}`}</td>
                      </tr>
                    ))}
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
