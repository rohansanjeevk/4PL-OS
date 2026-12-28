// One file on its way in (#1204): which column is which, what the file leaves open, names to settle, every row checked
// with a fix in place, then the write. Nothing reaches the log before the button at the bottom. The same steps serve
// shipments, orders and rate cards; the last two hand the cleaned rows to the readers the import tabs already use.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, type Client, type Location, type Party } from '@/kernel/ref';
import { missingFields, readOrders, readRateCards, SHEET_KINDS, type Field, type RowError, type SheetMapping } from '@/kernel/sheets';
import { cleanRows, dateNotes, findTable, questions, suggestMatches, withCurrency, type Answers, type CleanSpec, type Table } from '@/kernel/sheetclean';
import { importEvents, MAX_IMPORT, placePick, readShipments, SHIPMENT_FIELDS, SHIPMENT_SPEC, type NameAsk, type NamePick } from '@/kernel/shipsheet';
import { HOLDS, MAX_REASONS, projectSources, sourceFor, sourceId, unlocks, withdrawnIds, type DataSource, type Holds } from '@/kernel/datafeeds';
import { describePlace, loadGazetteer, searchPlaces, type Gazetteer, type Place } from '@/kernel/places';
import { hash } from '@/kernel/ids';
import { refId } from '@/kernel/work';
import type { Order } from '@/kernel/orders';
import type { RateCard } from '@/kernel/audit';
import { Btn, Chevron, cx, PageHead, SectionHead, Waiting } from './bits';
import { day } from './format';

export interface OpenFile {
  name: string;
  sheets: { name: string; rows: string[][] }[];
  orderSheets?: { name: string; rows: string[][] }[];
  practice: boolean;
}
export const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className="font-medium text-ai hover:underline">
    {children}
  </button>
);

/** What works with the data that is here, and what the next feed would switch on. */
export function Unlocks({ have, go }: { have: { shipments: number; orders: number; rates: number; status: boolean }; go: (route: string, tab?: string) => void }) {
  const list = unlocks(have);
  const next = list.find((u) => !u.on);
  return (
    <section aria-label="What your data switches on" className="min-w-0" data-testid="unlocks">
      <h2 className="text-section font-semibold">What your data switches on</h2>
      <ul className="mt-2">
        {list.map((u) => (
          <li key={u.feed} className="border-b border-line2 py-2 text-body last:border-b-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{u.feed}</span>
              <span className={cx('text-small', u.on ? 'text-ok' : 'text-muted')}>{u.on ? 'On' : u === next ? 'Next' : 'Not yet'}</span>
            </div>
            <div className="mt-0.5 text-small text-muted">
              {u.on ? u.screens.map((s, i) => <span key={s.label}>{i > 0 && ' · '}<Link onClick={() => go(s.route, s.tab)}>{s.label}</Link></span>) : `${u.screens.map((s) => s.label).join(', ')}: needs ${u.need}.`}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FIELDS: Record<Holds, Field[]> = { shipments: SHIPMENT_FIELDS, orders: SHEET_KINDS.orders.fields, rates: SHEET_KINDS.rates.fields };
const SPEC: Record<Holds, CleanSpec> = {
  shipments: SHIPMENT_SPEC,
  orders: { dates: ['ready', 'required'], numbers: ['qty', 'weight', 'volume'], weight: 'weight' },
  rates: { dates: ['validFrom', 'validTo'], numbers: ['rate'], currency: 'currency' },
};
const EVENT: Record<Holds, string> = { shipments: 'SHIPMENT_CREATED', orders: 'ORDER_CREATED', rates: 'RATECARD_PUBLISHED' };
const field = 'h-8 max-w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
const n = (x: number, h: Holds) => `${x.toLocaleString('en-IN')} ${x === 1 ? HOLDS[h].one : HOLDS[h].many}`;
const tidy = (name: string) => name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s*\(?\d[\d\s.()/-]*$/, '').trim().slice(0, 60) || 'Spreadsheet';

export function ConnectFile({ file, holds, setHolds, onClose, go, have }: { have: { shipments: number; orders: number; rates: number; status: boolean }; file: OpenFile; holds: Holds; setHolds: (h: Holds) => void; onClose: () => void; go: (route: string, tab?: string) => void }) {
  const k = useKernel();
  const sheets = holds === 'orders' ? (file.orderSheets ?? file.sheets) : file.sheets;
  const fields = FIELDS[holds];
  const spec = SPEC[holds];
  const saved = useMemo(() => projectSources(k.events), [k.events]);
  // the sheet of the workbook that looks most like what the file is said to hold
  const best = useMemo(() => sheets.map((s, i) => ({ i, s: findTable(s.rows, fields).score })).sort((a, b) => b.s - a.s)[0].i, [sheets, fields]);
  const [sheetPick, setSheet] = useState<number | null>(null);
  const sheet = sheetPick ?? best;
  const [edits, setEdits] = useState<Record<string, string>>({}); // `row:column`, typed over what the file says
  const table = useMemo<Table>(() => {
    const t = findTable(sheets[sheet].rows, fields);
    if (!Object.keys(edits).length) return t;
    return { ...t, rows: t.rows.map((r, i) => (r.length ? r.map((c, j) => edits[`${i + 1}:${t.headers[j]}`] ?? c) : r)) };
  }, [sheets, sheet, fields, edits]);
  const headers = table.headers.filter(Boolean);
  const known = useMemo(() => sourceFor(saved, holds, headers), [saved, holds, headers.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [nameEdit, setName] = useState<string | null>(null);
  const name = nameEdit ?? known?.name ?? tidy(file.name);
  const matches = useMemo(() => suggestMatches(table, fields, spec, known?.mapping), [table, fields, spec, known]);
  const [over, setOver] = useState<SheetMapping>({});
  const map: SheetMapping = useMemo(() => Object.fromEntries(matches.map((m) => [m.field.key, over[m.field.key] ?? m.column])), [matches, over]);
  const [said, setSaid] = useState<Answers>({});
  const answers = useMemo(() => ({ ...known?.answers, ...said }), [known, said]);
  const [fixedPick, setFixed] = useState<{ client?: string; mode?: 'ocean' | 'air' | 'road' } | null>(null);
  const fixed = useMemo(() => {
    const f = fixedPick ?? known?.fixed ?? {};
    return { client: map.client || !f.client || !CLIENT[f.client] ? undefined : f.client, mode: map.mode ? undefined : f.mode };
  }, [fixedPick, known, map.client, map.mode, k.customRef]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picks, setPicks] = useState<Record<string, NamePick>>({});
  const [left, setLeft] = useState(false);
  const [gaz, setGaz] = useState<Gazetteer | null>(null);
  const [gazErr, setGazErr] = useState('');
  useEffect(() => {
    if (holds === 'shipments' && !gaz) loadGazetteer().then(setGaz, (e) => setGazErr(String(e?.message ?? e)));
  }, [holds, gaz]);

  const missing = missingFields(map, fields);
  const asks = useMemo(() => (missing.length ? [] : questions(table, map, spec)), [table, map, spec, missing.length]);
  const open = asks.filter((q) => !q.options.some((o) => o.value === answers[q.id]));
  const clean = useMemo(() => cleanRows(table, map, spec, answers), [table, map, spec, answers]);
  const read = useMemo(() => {
    if (missing.length || open.length) return null;
    if (holds === 'shipments') {
      if (!gaz && !gazErr) return null;
      const r = readShipments({ clean, mapping: map, fixed, picks, gaz, ships: [...k.archived.values(), ...k.shipments.values()], withdrawn: withdrawnIds(k.events), leftAsPlanned: left, now: Date.now() });
      return { kind: 'shipments' as const, r, ready: r.ready.length + r.updates.length, already: r.already.length, refused: r.refused };
    }
    // cells this page could not read, then what the reader itself refuses
    const bad: RowError[] = clean.bad.map((b) => ({ row: b.row, msg: b.msg }));
    const merge = (errs: RowError[]) => [...bad, ...errs.filter((e) => !bad.some((b) => b.row === e.row))].sort((a, b) => a.row - b.row);
    if (holds === 'orders') {
      const r = readOrders(clean.rows, map, k.orders);
      const isHere = (e: RowError) => / already exists$/.test(e.msg);
      return { kind: 'orders' as const, orders: r.orders, ready: r.orders.length, already: r.errors.filter(isHere).length, refused: merge(r.errors.filter((e) => !isHere(e))) };
    }
    const c = withCurrency(table, clean.rows, map, answers);
    const r = readRateCards(c.rows, c.mapping, k.rateCards, Date.now(), `Spreadsheet: ${file.name}`);
    return { kind: 'rates' as const, cards: r.cards, ready: r.cards.length, already: 0, refused: merge(r.errors) };
  }, [missing.length, open.length, holds, gaz, gazErr, clean, map, fixed, picks, left, k.archived, k.shipments, k.events, k.orders, k.rateCards, table, answers, file.name, k.customRef]); // eslint-disable-line react-hooks/exhaustive-deps

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ text: string; more: string; updated: number } | null>(null);
  const adds = read?.kind === 'shipments' ? read.r.add : null;
  const newRefs = adds ? adds.clients.length + adds.parties.length + adds.locations.length : 0;
  const noRef = newRefs > 0 && !k.can('REF_LOCATION_SET');
  const allowed = k.canWrite && k.can(EVENT[holds]);
  const refusedRows = new Set(read?.refused.map((x) => x.row)).size;
  const tooMany = !!read && read.ready > MAX_IMPORT;

  const write = async () => {
    if (!read || !read.ready) return;
    setBusy(true);
    setErr('');
    try {
      const at = Date.now();
      const importId = `imp-${hash(`${file.name}:${at}:${k.me}`).slice(0, 10)}`;
      const label = `Spreadsheet: ${file.name}`.slice(0, 120);
      if (read.kind === 'shipments') {
        const a = read.r.add;
        if (newRefs) await k.importReference({ clients: a.clients, parties: a.parties, locations: a.locations }, label);
        await k.importShipments((c) => importEvents(read.r, { importId, ...c }), label);
      } else if (read.kind === 'orders') await k.createOrders(read.orders, 'csv');
      else await k.publishCards(read.cards);
      const id = sourceId(holds, name);
      const remembered = Object.fromEntries(Object.entries(saved.find(s => s.id === id)?.answers ?? {}).filter(([key]) => key.startsWith('place-alias:') || key.startsWith('date:')));
      const src: DataSource = { id, name: name.trim(), holds, mapping: map, answers: { ...remembered, ...Object.fromEntries(Object.entries(answers).filter(([key]) => asks.some((q) => q.id === key))) }, ...(fixed.client || fixed.mode ? { fixed } : {}) };
      const dates = Object.fromEntries(dateNotes(table, map, spec, answers).flatMap((d) => (d.style ? [[d.column, d.style]] : [])));
      const updated = read.kind === 'shipments' ? read.r.updates.length : 0;
      await k.record({ type: 'DATA_SOURCE_SET', dataSource: src }, 'feeds', `src:${src.id}:${at}`);
      await k.record(
        { type: 'DATA_IMPORTED', importId, sourceId: src.id, sourceName: src.name, holds, file: file.name.slice(0, 120), columns: headers.slice(0, 80), got: table.records, taken: read.ready, updated, already: read.already, refused: refusedRows, reasons: read.refused.slice(0, MAX_REASONS), dates, ...(answers.unit ? { unit: answers.unit } : {}), ...(read.kind === 'shipments' ? { ids: read.r.ready.map((s) => s.id) } : {}), ...(file.practice ? { practice: true } : {}) },
        'feeds',
        importId,
      );
      setDone({ text: updated === read.ready && updated ? `${updated} shipment${updated === 1 ? '' : 's'} updated` : `${n(read.ready - updated, holds)} ${read.ready - updated === 1 ? 'is' : 'are'} in${updated ? `, ${updated} updated` : ''}`, more: `${read.already ? `${read.already} were already here. ` : ''}${refusedRows ? `${refusedRows} row${refusedRows === 1 ? ' was' : 's were'} refused; the reasons are kept under “Files brought in”. ` : ''}The next file from “${src.name}” starts from what you confirmed.`, updated });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'It could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="scroll-y h-full" data-testid="connect-done">
        <PageHead title={done.text} sub={done.more} />
        <div className="flex flex-wrap gap-2 px-5 py-4">
          {holds === 'shipments' && <Btn kind="solid" onClick={() => go('network', 'map')}>See them on the map</Btn>}
          {holds === 'shipments' && <Btn kind="line" onClick={() => go('shipments')}>Open the list</Btn>}
          {holds === 'orders' && <Btn kind="solid" onClick={() => go('orders', 'orders')}>Open orders</Btn>}
          {holds === 'rates' && <Btn kind="solid" onClick={() => go('audit', 'cards')}>Open rate cards</Btn>}
          <Btn kind="line" onClick={onClose}>Bring in another file</Btn>
        </div>
        <div className="max-w-[70ch] px-5 pb-8">
          <Unlocks have={have} go={go} />
        </div>
      </div>
    );

  const required = matches.filter((m) => m.field.required && !map[m.field.key]);
  const doubtful = matches.filter((m) => map[m.field.key] && over[m.field.key] === undefined && m.doubt);
  const settled = matches.filter((m) => map[m.field.key] && !doubtful.includes(m));
  const unused = headers.filter((h) => !Object.values(map).includes(h));
  const row = (m: (typeof matches)[number]) => (
    <MatchRow key={m.field.key} f={m.field} column={map[m.field.key]} table={table} headers={headers} taken={map} note={over[m.field.key] !== undefined ? 'you chose this' : m.how === 'remembered' ? 'as last time' : m.doubt} warn={!map[m.field.key] || (over[m.field.key] === undefined && !!m.doubt)} set={(v) => setOver({ ...over, [m.field.key]: v })} />
  );
  const waiting = read?.kind === 'shipments' ? read.r.names.filter((x) => !x.sure && !picks[x.key]) : [];
  const title = missing.length ? `Which column is ${missing[0].toLowerCase()}?` : open.length ? `${open.length === 1 ? 'One thing' : `${open.length} things`} the file does not say` : waiting.length ? `${waiting.length} name${waiting.length === 1 ? '' : 's'} to settle` : !read ? 'Reading the file' : read.ready ? `${n(read.ready, holds)} ready to bring in` : read.already ? `Nothing new: ${read.already} already here` : 'Nothing in this file can be brought in yet';

  return (
    <div className="flex h-full flex-col" data-testid="connect-file">
      <PageHead title={title} sub={`${file.name}: ${table.records.toLocaleString('en-IN')} rows, header on row ${table.headerRow}${table.skipped.length ? `; ${table.skipped.length} row${table.skipped.length === 1 ? '' : 's'} skipped (row ${table.skipped.slice(0, 3).map((s) => `${s.row}: ${s.why}`).join('; row ')})` : ''}. Nothing is saved yet.`}>
        <Btn kind="line" onClick={onClose}>Choose another file</Btn>
      </PageHead>
      <div className="scroll-y min-h-0 flex-1">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b border-line px-5 py-3 text-body">
          <label className="text-small text-muted">
            It holds
            <select className={cx(field, 'mt-0.5 block text-ink')} value={holds} onChange={(e) => (setHolds(e.target.value as Holds), setOver({}), setSaid({}), setPicks({}))}>
              {(Object.keys(HOLDS) as Holds[]).map((h) => <option key={h} value={h}>{HOLDS[h].label}</option>)}
            </select>
          </label>
          {sheets.length > 1 && (
            <label className="text-small text-muted">
              Sheet
              <select className={cx(field, 'mt-0.5 block text-ink')} value={sheet} onChange={(e) => (setSheet(+e.target.value), setOver({}), setSaid({}), setEdits({}))}>
                {sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label className="text-small text-muted">
            What you call this source
            <input className={cx(field, 'mt-0.5 block w-60 text-ink')} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          {known && nameEdit === null && <span className="pb-1.5 text-small text-muted">Recognised by its columns: your last answers are filled in.</span>}
        </div>

        <section aria-label="Columns" className="border-b border-line pb-4">
          <SectionHead title="Columns" note={`${Object.values(map).filter(Boolean).length} of ${headers.length} used`} />
          <div className="px-5">
            {[...required, ...doubtful].map(row)}
            <Fold label={`${settled.length} matched${doubtful.length || required.length ? ' and sure' : ''}`} hint={settled.map((m) => m.field.label).slice(0, 6).join(', ')} start={false}>
              {settled.map(row)}
            </Fold>
            {unused.length > 0 && (
              <Fold label={`${unused.length} column${unused.length === 1 ? '' : 's'} not used`} hint={unused.slice(0, 6).join(', ')} start={false}>
                <p className="py-1 text-small text-muted">These are left where they are. If one holds something below, choose it.</p>
                {matches.filter((m) => !m.field.required && !map[m.field.key]).map(row)}
              </Fold>
            )}
          </div>
          {holds === 'shipments' && !missing.length && (!map.client || !map.mode) && (
            <div className="mt-3 flex flex-wrap items-end gap-4 px-5">
              {!map.client && (
                <label className="text-small text-muted">
                  No client column. Whose freight is it?
                  <ClientPick value={fixed.client ?? ''} onPick={(client) => setFixed({ ...fixed, client: client || undefined })} />
                </label>
              )}
              {!map.mode && (
                <label className="text-small text-muted">
                  No mode column. Every row is
                  <select className={cx(field, 'mt-0.5 block text-ink')} value={fixed.mode ?? ''} onChange={(e) => setFixed({ ...fixed, mode: (e.target.value || undefined) as 'road' | undefined })}>
                    <option value="">As its carrier</option>
                    <option value="ocean">Sea</option>
                    <option value="air">Air</option>
                    <option value="road">Road</option>
                  </select>
                </label>
              )}
            </div>
          )}
        </section>

        {asks.length > 0 && (
          <section aria-label="What the file does not say" className="border-b border-line pb-4">
            <SectionHead title="What the file does not say" note={open.length ? 'Answer these to go on' : 'Answered'} />
            <div className="space-y-3 px-5">
              {asks.map((q) => (
                <fieldset key={q.id} className="text-body">
                  <legend className="font-medium">{q.ask}</legend>
                  <p className="text-small text-muted">{q.detail}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {q.options.map((o) => (
                      <label key={o.value} className={cx('inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-control border px-2.5', answers[q.id] === o.value ? 'border-[color:var(--ink)] bg-sel font-medium' : 'border-line bg-raise hover:bg-hover')}>
                        <input type="radio" name={q.id} checked={answers[q.id] === o.value} onChange={() => setSaid({ ...said, [q.id]: o.value })} className="accent-[var(--ink)]" />
                        {o.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          </section>
        )}

        {!missing.length && !open.length && !read && <Waiting className="px-5 py-6">Loading the list of places…</Waiting>}
        {gazErr && <p role="alert" className="px-5 py-3 text-body text-amber">The place list did not load ({gazErr}). Places on record still match; choose the others by hand.</p>}

        {read?.kind === 'shipments' && read.r.names.length > 0 && <Names asks={read.r.names} picks={picks} setPick={(key, p) => setPicks({ ...picks, [key]: p })} gaz={gaz} add={read.r.add} noRef={noRef} />}

        {read && (
          <section aria-label="Check" className="pb-6">
            <SectionHead title="Check before it is saved" />
            <dl className="stat-row grid grid-cols-2 border-y border-line sm:grid-cols-4">
              <Count label="New" v={read.ready - (read.kind === 'shipments' ? read.r.updates.length : 0)} />
              <Count label="Updated" v={read.kind === 'shipments' ? read.r.updates.length : 0} />
              <Count label="Already here" v={read.already} />
              <Count label="Rows refused" v={refusedRows} tone={refusedRows ? 'red' : undefined} />
            </dl>
            <ul className="space-y-0.5 px-5 py-3 text-small text-muted">
              {dateNotes(table, map, spec, answers).map((d) => <li key={d.column}>{d.text}</li>)}
              {read.kind === 'shipments' && read.r.notes.map((t) => <li key={t}>{t}</li>)}
              {read.kind === 'shipments' && read.r.unsaid > 0 && (
                <li className="pt-1 text-body text-ink">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" checked={left} onChange={(e) => setLeft(e.target.checked)} className="mt-1 accent-[var(--ink)]" />
                    <span>
                      <b className="font-medium">{read.r.unsaid} should have left by now, and the file does not say they did.</b> Tick this only if you know they left as planned; it is recorded in your name. Otherwise the map keeps them where they start.
                    </span>
                  </label>
                </li>
              )}
            </ul>
            {read.refused.length > 0 && <Refused list={read.refused} table={table} map={map} fields={fields} edits={edits} setEdits={setEdits} />}
            <Ready read={read} />
          </section>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-panel px-5 py-3 text-body">
        <Btn kind="solid" busy={busy} disabled={busy || !read?.ready || !allowed || noRef || tooMany || !name.trim()} onClick={() => void write()}>
          {read?.ready ? `Bring in ${n(read.ready, holds)}` : 'Bring them in'}
        </Btn>
        <span role={err ? 'alert' : undefined} className={cx('min-w-0 flex-1 text-small', err ? 'text-red' : 'text-muted')}>
          {err || (!allowed ? (holds === 'rates' ? 'Publishing rate cards needs an admin.' : 'Your role cannot bring these in.') : noRef ? 'This adds places, carriers or clients, which needs an admin.' : tooMany ? `At most ${MAX_IMPORT.toLocaleString('en-IN')} at a time: split the file.` : missing.length ? 'Choose the missing column first.' : open.length ? 'Answer what the file does not say first.' : read && refusedRows ? `${refusedRows} refused row${refusedRows === 1 ? '' : 's'} will be left out.` : read?.ready && k.workspace === 'live' ? 'They go into your live workspace.' : '')}
        </span>
      </div>
    </div>
  );
}

const Count = ({ label, v, tone }: { label: string; v: number; tone?: 'red' }) => (
  <div className="border-r border-line px-5 py-2.5 last:border-r-0">
    <dt className="text-small text-muted">{label}</dt>
    <dd className={cx('tnum text-page font-semibold', tone === 'red' && 'text-red')}>{v.toLocaleString('en-IN')}</dd>
  </div>
);
function Fold({ label, hint, start, children }: { label: string; hint?: string; start: boolean; children: ReactNode }) {
  const [on, setOn] = useState(start);
  return (
    <div className="border-t border-line2 first:border-t-0">
      <button type="button" aria-expanded={on} onClick={() => setOn(!on)} className="flex min-h-8 w-full items-center gap-1.5 text-left text-body hover:bg-hover">
        <Chevron open={on} />
        <span className="shrink-0 font-medium">{label}</span>
        {!on && hint && <span className="min-w-0 truncate text-small text-muted">{hint}</span>}
      </button>
      {on && <div className="pb-2">{children}</div>}
    </div>
  );
}
function MatchRow({ f, column, table, headers, taken, note, warn, set }: { f: Field; column: string; table: Table; headers: string[]; taken: SheetMapping; note?: string; warn: boolean; set: (v: string) => void }) {
  const j = table.headers.indexOf(column);
  const sample = j < 0 ? [] : table.rows.slice(table.headerRow).flatMap((r) => (r[j] ? [r[j]] : [])).slice(0, 2);
  return (
    <label className="grid items-center gap-x-3 gap-y-0.5 border-t border-line2 py-1.5 text-body first:border-t-0 sm:grid-cols-[11rem_16rem_minmax(0,1fr)]">
      <span className={cx('font-medium', !column && f.required && 'text-red')}>{f.label}</span>
      <select className={cx(field, 'w-full')} value={column} onChange={(e) => set(e.target.value)} aria-label={`Column for ${f.label}`}>
        <option value="">Not in the file</option>
        {headers.map((h) => <option key={h} value={h} disabled={h !== column && Object.values(taken).includes(h)}>{h}</option>)}
      </select>
      <span className="min-w-0 text-small text-muted [overflow-wrap:anywhere]">
        {sample.length > 0 && <span className="text-ink">{sample.join(', ')}</span>}
        {warn && note ? <span className="text-amber"> {note}: check it</span> : note ? ` ${note}` : !column ? (f.hint ?? '') : ''}
      </span>
    </label>
  );
}
function ClientPick({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const k = useKernel();
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const add = async () => {
    const nm = name.trim();
    try {
      const id = refId(nm, (x) => !!CLIENT[x]);
      await k.saveClient({ id, name: nm, short: nm.split(/\s+/)[0].slice(0, 18), sla: 'standard' });
      setName('');
      onPick(id);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-2 text-ink">
      {CLIENTS.length > 0 && (
        <select className={field} value={value} aria-label="Whose freight it is" onChange={(e) => onPick(e.target.value)}>
          <option value="">Choose…</option>
          {CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      {!value && k.can('REF_CLIENT_SET') && (
        <>
          <input className={cx(field, 'w-48')} value={name} aria-label="New client name" placeholder={CLIENTS.length ? 'or a new name' : 'Company name'} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim().length > 1) { e.preventDefault(); void add(); } }} />
          <Btn kind="line" disabled={name.trim().length < 2} onClick={() => void add()}>Add</Btn>
        </>
      )}
      {err && <span className="text-red">{err}</span>}
    </span>
  );
}

const KIND_WORD = { client: 'Client', carrier: 'Carrier', place: 'Place' } as const;
const MODE_WORD = { ocean: 'by sea', air: 'by air', road: 'by road' } as const;
const label = (p: NamePick, kind: NameAsk['kind']) => {
  if ('use' in p) return kind === 'client' ? CLIENT[p.use]?.name : kind === 'carrier' ? PARTY[p.use]?.name : LOC[p.use] ? `${LOC[p.use].name}, ${LOC[p.use].country}` : p.use;
  return kind === 'place' ? `${p.add.name}, ${(p.add as Location).country}` : p.add.name;
};
/** Names the OS could not place by itself, one question each; the ones it could are folded away with what will be added. */
function Names({ asks, picks, setPick, gaz, add, noRef }: { asks: NameAsk[]; picks: Record<string, NamePick>; setPick: (key: string, p: NamePick) => void; gaz: Gazetteer | null; add: { clients: Client[]; parties: Party[]; locations: Location[] }; noRef: boolean }) {
  const doubt = asks.filter((a) => !a.sure);
  const sure = asks.filter((a) => a.sure);
  const news = [...add.clients.map((c) => `${c.name} (client)`), ...add.parties.map((c) => `${c.name} (${c.kind === 'ocean' ? 'sea' : c.kind} carrier)`), ...add.locations.map((l) => `${l.name}, ${l.country}`)];
  return (
    <section aria-label="Names" className="border-b border-line pb-4" data-testid="names">
      <SectionHead title="Places, carriers and clients" note={doubt.length ? `${doubt.filter((d) => picks[d.key]).length} of ${doubt.length} settled` : 'All recognised'} />
      <div className="px-5">
        {doubt.map((a) => <NameRow key={a.key} a={a} pick={picks[a.key]} setPick={(p) => setPick(a.key, p)} gaz={gaz} />)}
        {sure.length > 0 && (
          <Fold label={`${sure.length} recognised`} hint={sure.map((a) => a.text).slice(0, 6).join(', ')} start={false}>
            <ul className="text-body">
              {sure.map((a) => (
                <li key={a.key} className="flex flex-wrap items-center gap-x-2 border-t border-line2 py-1">
                  <span>{a.text}</span>
                  <span className="text-muted">is {label(picks[a.key] ?? a.suggest!, a.kind)} · {a.why}</span>
                </li>
              ))}
            </ul>
          </Fold>
        )}
        {news.length > 0 && <p className={cx('pt-2 text-small', noRef ? 'text-amber' : 'text-muted')}>Added to your master data with this file: {news.slice(0, 12).join(', ')}{news.length > 12 ? ` and ${news.length - 12} more` : ''}. New clients start on the standard service level.{noRef ? ' That needs an admin.' : ''}</p>}
      </div>
    </section>
  );
}
function NameRow({ a, pick, setPick, gaz }: { a: NameAsk; pick?: NamePick; setPick: (p: NamePick) => void; gaz: Gazetteer | null }) {
  const [q, setQ] = useState('');
  const prefer = a.mode === 'ocean' ? 'port' : a.mode === 'air' ? 'airport' : 'city';
  const found = useMemo(() => (gaz && q.trim().length > 1 ? searchPlaces(gaz, q, { prefer, limit: 8 }).filter((p) => prefer === 'city' || p.kind === prefer).slice(0, 5) : []), [gaz, q, prefer]);
  const places = [...(a.others ?? [])].filter((p) => prefer === 'city' || p.kind === prefer);
  const isPick = (p: NamePick) => JSON.stringify(p) === JSON.stringify(pick);
  const opts: { p: NamePick; text: string }[] = [];
  if (a.suggest) opts.push({ p: a.suggest, text: label(a.suggest, a.kind) ?? '' });
  const place = (x: Place) => ({ p: placePick(x, 'to'), text: `${x.name}, ${x.country}${x.code ? ` (${x.code})` : ''}` });
  for (const x of a.kind === 'place' ? [...places, ...found] : []) {
    const o = place(x);
    if (!opts.some((y) => JSON.stringify(y.p) === JSON.stringify(o.p) || y.text === o.text)) opts.push({ ...o, text: o.text || describePlace(x) });
  }
  const list = a.kind === 'client' ? CLIENTS : a.kind === 'carrier' ? PARTIES.filter((p) => p.kind !== 'warehouse' && (!a.mode || p.kind === a.mode)) : LOCATIONS.filter((l) => prefer === 'city' || l.kind === prefer);
  if (a.kind !== 'place' && a.text && a.suggest && 'use' in a.suggest && (a.kind === 'client' || a.mode)) {
    const nm = a.text.trim();
    const id = refId(nm, (x) => !!(a.kind === 'client' ? CLIENT : PARTY)[x]);
    opts.push({ p: { add: a.kind === 'client' ? { id, name: nm, short: nm.slice(0, 18), sla: 'standard' } : { id, name: nm, kind: a.mode!, code: refId(nm, () => false), feed: 'Manual / email' } }, text: `Add “${nm}” as new` });
  }
  return (
    <fieldset className="border-t border-line2 py-2.5 text-body first:border-t-0">
      <legend className="sr-only">{KIND_WORD[a.kind]} {a.text || 'left out'}</legend>
      <div>
        <span className="text-small text-muted">{KIND_WORD[a.kind]}{a.mode ? ` ${MODE_WORD[a.mode]}` : ''}</span> <span className="font-medium">{a.text || 'left out'}</span>{' '}
        <span className="text-small text-muted">{a.why}; row{a.rows.length === 1 ? '' : 's'} {a.rows.slice(0, 4).join(', ')}{a.rows.length > 4 ? ` and ${a.rows.length - 4} more` : ''}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {opts.map((o) => (
          <button key={o.text} type="button" aria-pressed={isPick(o.p)} onClick={() => setPick(o.p)} className={cx('min-h-8 rounded-control border px-2.5 text-left', isPick(o.p) ? 'border-[color:var(--ink)] bg-sel font-medium' : 'border-line bg-raise hover:bg-hover')}>
            {o.text}
          </button>
        ))}
        <select className={cx(field, 'w-44')} aria-label={`${a.text || KIND_WORD[a.kind]}: choose one on record`} value={pick && 'use' in pick ? pick.use : ''} onChange={(e) => e.target.value && setPick({ use: e.target.value })}>
          <option value="">One on record…</option>
          {[...list].sort((x, y) => x.name.localeCompare(y.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {a.kind === 'place' && <input className={cx(field, 'w-44')} aria-label={`Search for ${a.text}`} placeholder="Search the place list" value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
    </fieldset>
  );
}

/** Refused rows with their reasons, each opening to its own cells so it can be put right here. */
function Refused({ list, table, map, fields, edits, setEdits }: { list: RowError[]; table: Table; map: SheetMapping; fields: Field[]; edits: Record<string, string>; setEdits: (e: Record<string, string>) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const rows = [...new Set(list.map((x) => x.row))];
  return (
    <div className="border-t border-line px-5 py-3" data-testid="refused">
      <h3 className="text-body font-semibold">Refused, and why</h3>
      <ul className="text-body">
        {rows.slice(0, all ? 200 : 8).map((r) => {
          const on = open === r;
          const cells = table.rows[r - 1] ?? [];
          return (
            <li key={r} className="border-b border-line2 py-1.5 last:border-b-0">
              <div className="flex items-start gap-3">
                <span className="tnum w-14 shrink-0 text-muted">Row {r}</span>
                <span className="min-w-0 flex-1">{list.filter((x) => x.row === r).map((x) => x.msg).join('; ')}</span>
                {cells.length > 0 && r > table.headerRow && <Btn onClick={() => setOpen(on ? null : r)}>{on ? 'Close' : 'Put it right'}</Btn>}
              </div>
              {on && (
                <div className="mt-1.5 grid gap-x-3 gap-y-1.5 pb-1 sm:grid-cols-3 lg:grid-cols-4 sm:pl-[4.25rem]">
                  {fields.filter((f) => map[f.key]).map((f) => {
                    const key = `${r}:${map[f.key]}`;
                    return (
                      <label key={f.key} className="text-small text-muted">
                        {f.label}
                        <Cell value={cells[table.headers.indexOf(map[f.key])] ?? ''} label={`${f.label}, row ${r}`} set={(v) => setEdits({ ...edits, [key]: v })} />
                      </label>
                    );
                  })}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > 8 && !all && <Btn onClick={() => setAll(true)}>Show {Math.min(rows.length, 200)} rows</Btn>}
      {rows.length > 200 && all && <p className="text-small text-muted">The first 200 of {rows.length} are shown. When many rows share a reason, the column above is usually the cause.</p>}
    </div>
  );
}
/** Kept while typing, read again when the person leaves the field, so a row does not vanish half typed. */
function Cell({ value, label, set }: { value: string; label: string; set: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input className={cx(field, 'mt-0.5 block w-full text-ink')} aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && set(v)} onKeyDown={(e) => e.key === 'Enter' && v !== value && set(v)} />;
}

type Read = { kind: 'shipments'; r: ReturnType<typeof readShipments> } | { kind: 'orders'; orders: Order[] } | { kind: 'rates'; cards: RateCard[] };
function Ready({ read }: { read: Read }) {
  const recs = (id: string, add?: { id: string; name: string }[]) => LOC[id]?.name ?? add?.find((l) => l.id === id)?.name ?? id;
  const rows: { key: string; cells: ReactNode[] }[] =
    read.kind === 'shipments'
      ? [
          ...read.r.ready.map((s) => {
            const f = s.input.legs[0], l = s.input.legs[s.input.legs.length - 1];
            const tz = (id: string) => LOC[id]?.tz ?? read.r.add.locations.find((x) => x.id === id)?.tz;
            const on = (t: number, id: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz(id) }).format(t);
            return { key: s.id, cells: [s.input.refs['Shipment no'] ?? s.input.refs.Container ?? `Row ${s.rows[0]}`, `${recs(f.from, read.r.add.locations)} to ${recs(l.to, read.r.add.locations)}`, s.input.legs.map((x) => ({ ocean: 'Sea', air: 'Air', road: 'Road', warehouse: 'Warehouse' })[x.mode]).join(', then '), on(f.departAt, f.from), on(l.arriveAt, l.to), PARTY[f.partyId]?.name ?? read.r.add.parties.find((p) => p.id === f.partyId)?.name ?? f.partyId, `${Math.round(s.input.weightKg).toLocaleString('en-IN')} kg`] };
          }),
          ...read.r.updates.map((u) => ({ key: `u${u.id}`, cells: [u.ref, u.what.join(', '), 'Update', '', '', '', ''] })),
        ]
      : read.kind === 'orders'
        ? read.orders.map((o) => ({ key: o.id, cells: [o.ref, `${recs(o.origin)} to ${recs(o.destination)}`, CLIENT[o.clientId]?.short, day(o.readyAt), day(o.requiredAt), `${o.lines.length} line${o.lines.length === 1 ? '' : 's'}`, `${o.weightKg.toLocaleString('en-IN')} kg`] }))
        : read.cards.map((c) => ({ key: c.id, cells: [PARTY[c.partyId]?.name, `${recs(c.from)} to ${recs(c.to)}`, `Version ${c.version}`, day(c.validFrom), day(c.validTo), `per ${c.basis}`, Object.values(c.base).map((v) => `${c.ccy} ${v.toLocaleString('en-IN')}`).join(', ')] }));
  if (!rows.length) return null;
  const head = read.kind === 'rates' ? ['Carrier', 'Lane', 'Version', 'From', 'Until', 'Charged', 'Rate'] : read.kind === 'orders' ? ['PO', 'Route', 'Client', 'Ready', 'Required', 'Lines', 'Weight'] : ['Shipment', 'Route', 'Mode', 'Leaves', 'Arrives', 'Carrier', 'Weight'];
  return (
    <div className="overflow-x-auto border-t border-line" data-testid="ready">
      <table className="w-full min-w-[760px] text-body">
        <thead>
          <tr className="border-b border-line text-left text-small text-muted">{head.map((h, i) => <th key={h} className={cx('px-3 py-1.5 font-medium first:pl-5 last:pr-5', i === 6 && 'text-right')}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, 50).map((r) => <tr key={r.key} className="border-b border-line2">{r.cells.map((c, i) => <td key={i} className={cx('px-3 py-1.5 first:pl-5 last:pr-5', i === 0 && 'font-medium', i === 6 && 'tnum text-right')}>{c}</td>)}</tr>)}
        </tbody>
      </table>
      {rows.length > 50 && <p className="px-5 py-2 text-small text-muted">The first 50 of {rows.length.toLocaleString('en-IN')} are shown.</p>}
    </div>
  );
}
