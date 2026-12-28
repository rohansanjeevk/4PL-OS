// Orders, rate cards and carrier scorecards from a spreadsheet (#317), and clients, carriers, sites and lanes
// (#371, opened from Master data, one sheet at a time or a whole workbook): choose what the file holds, check the column mapping, see every row's problems,
// then write the rows that pass through the paths that already exist.
import { useMemo, useState, type ReactNode } from 'react';
import { rateMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { practiceShipperPlanning } from '@/kernel/practiceshipper';
import { applyPlaceAliases, guessMapping, missingFields, orderTable, placeAliasKey, readOrders, readRateCards, readScorecards, sampleOrderRows, sampleRateRows, sampleScoreRows, SHEET_KINDS, toRecords, type SheetKind, type SheetMapping } from '@/kernel/sheets';
import { projectSources, sourceId, type DataSource } from '@/kernel/datafeeds';
import { cleanRows, questions, type CleanSpec, type Table } from '@/kernel/sheetclean';
import { locationChoices, resolveLocation } from '@/kernel/intake';
import { CLIENT, CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, isBuiltin, type Client, type Location, type Party } from '@/kernel/ref';
import { laneSheet, laneTemplate, readClients, readLanes, readParties, readSites, readWorkbook, refSheet, refTemplate, REF_HELP, REF_TITLE, sampleRefRows, type ImportKind, type RefKnown, type RefRead } from '@/kernel/refsheets';
import { allLanes, type Lane } from '@/kernel/lanes';
import { PROFILES } from '@/kernel/sim';
import { fmtMoney, sampleOrders } from '@/kernel/orders';
import { hash } from '@/kernel/ids';
import { Btn, cx } from './bits';
import { day } from './format';
import { downloadWorkbook, readFileRows, readFileSheets, rowsToFile } from './xlsx';
import { readDiesel, readMarket, readTariff, readTolls, scheduleDate } from '@/kernel/sheetreads';
import { sampleDieselRows, weekLabel } from '@/kernel/surcharges';
import { sampleMarketRows } from '@/kernel/market';
import { sampleTollRows } from '@/kernel/shouldcost';
import { readWarnings, sampleWeatherRows } from '@/kernel/weathersheet';
import { windowText, WEATHER_KIND_LABEL } from '@/kernel/weather';
import { importBatches, productMaster, readProducts, sampleProductRows } from '@/kernel/product';
import { HANDLING } from '@/kernel/pack3d';
import { sampleTariffRows, tariffBatches, tariffCode } from '@/kernel/tariff';

const KINDS: SheetKind[] = ['orders', 'rates', 'scores'];
const sel = 'h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
const isRef = (x: SheetKind): x is ImportKind => x === 'clients' || x === 'parties' || x === 'sites' || x === 'lanes';
const REF_EVENT: Record<ImportKind, string> = { clients: 'REF_CLIENT_SET', parties: 'REF_PARTY_SET', sites: 'REF_LOCATION_SET', lanes: 'REF_LANE_SET' };
const REF_NOUN: Record<ImportKind, string> = { clients: 'clients', parties: 'carriers and warehouses', sites: 'sites', lanes: 'lanes' };
const DATE_FIELDS: Partial<Record<SheetKind, string[]>> = { orders: ['ready', 'required'], rates: ['validFrom', 'validTo'], scores: ['from', 'to'], diesel: ['week'], market: ['date'], tolls: ['checked'], weather: ['from', 'to', 'issued'] };
const PLACE_FIELDS: Partial<Record<SheetKind, string[]>> = { orders: ['origin', 'destination'], rates: ['origin', 'destination'], diesel: ['place'], market: ['origin', 'destination'], tolls: ['from', 'to'] };
type AnyRef = Client | Party | Location | Lane;
const recName = (r: AnyRef) => ('name' in r ? r.name : r.label);

/** `kinds` limits what the file may hold: Intake offers orders, rates and scores; Master data the reference sheets,
 *  and with `workbook` a whole workbook of them at once. */
export function SheetImport({ kinds = KINDS, initial, workbook, head }: { kinds?: SheetKind[]; initial?: SheetKind; workbook?: boolean; head?: ReactNode } = {}) {
  const k = useKernel();
  const [kind, setKind] = useState<SheetKind>(initial ?? kinds[0]);
  const [whole, setWhole] = useState(false);
  const [practice, setPractice] = useState(false); // the file came from "Try a sample file"
  const [file, setFile] = useState<{ name: string; rows: string[][]; orderRows: string[][] } | null>(null);
  const [map, setMap] = useState<SheetMapping>({});
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tariffDate, setTariffDate] = useState(''); // the schedule's own date, typed in (#460)
  const [tariffSource, setTariffSource] = useState('');
  const [dateAnswers, setDateAnswers] = useState<Record<string, string>>({});
  const [placeInputs, setPlaceInputs] = useState<Record<string, string>>({});
  const [samePlaceInFile, setSamePlaceInFile] = useState(false);
  const [placeSourceId, setPlaceSourceId] = useState('');
  const [placeSourceName, setPlaceSourceName] = useState('');
  const [rememberPlace, setRememberPlace] = useState(false);
  const [localPlaceAliases, setLocalPlaceAliases] = useState<Record<string, Record<string, string>>>({});
  const placeSources = useMemo(() => projectSources(k.events), [k.events]);
  const placeSource = placeSources.find(s => s.id === placeSourceId);

  const headers = useMemo(() => (file ? (kind === 'orders' ? orderTable(file.orderRows) : toRecords(file.rows)).headers.filter(Boolean) : []), [file, kind]);
  const choose = (k2: SheetKind, f = file) => {
    setWhole(false);
    setKind(k2);
    setDateAnswers({});
    setPlaceInputs({});
    setPlaceSourceId('');
    setRememberPlace(false);
    setMap(f ? guessMapping((k2 === 'orders' ? orderTable(f.orderRows) : toRecords(f.rows)).headers, k2) : {});
    setMsg(null);
  };
  const open = async (f: File) => {
    setErr(null);
    setMsg(null);
    try {
      const rows = await readFileRows(f, true);
      const orderRows = /\.(xlsx|xlsm|xls|ods)$/i.test(f.name) ? rows : await readFileRows(f, true, true);
      const next = { name: f.name, rows, orderRows };
      setPractice(false);
      setDateAnswers({});
      setPlaceInputs({});
      setPlaceSourceId('');
      setRememberPlace(false);
      setFile(next);
      setMap(guessMapping((kind === 'orders' ? orderTable(orderRows) : toRecords(rows)).headers, kind));
    } catch {
      setErr('That file couldn’t be read. Use Excel (.xlsx) or CSV.');
    }
  };
  const sample = async () => {
    const now = Date.now();
    const seed = Math.floor(Math.random() * 1e6);
    if (isRef(kind)) return open(await rowsToFile(sampleRefRows(kind, seed), `sample-${kind}.xlsx`));
    if (kind === 'orders') return open(await rowsToFile(sampleOrderRows(sampleOrders(4, now, seed, practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind }))), 'sample-orders.xlsx'));
    if (kind === 'diesel') return open(await rowsToFile(sampleDieselRows(now, 12, seed), 'sample-diesel-prices.xlsx'));
    if (kind === 'market') {
      await open(await rowsToFile(sampleMarketRows([...k.rateCards.values()], k.now, seed), 'sample-market-rates.xlsx'));
      return setPractice(true);
    }
    if (kind === 'tolls') return open(await rowsToFile(sampleTollRows(allLanes().flatMap((l) => l.legs.filter((g) => g.mode === 'road')), now, seed), 'sample-tolls.xlsx'));
    if (kind === 'products') return open(await rowsToFile(sampleProductRows(HANDLING), 'sample-items.xlsx'));
    if (kind === 'tariff') {
      await open(await rowsToFile(sampleTariffRows(), 'sample-customs-tariff.xlsx'));
      setTariffDate(new Date(now).toISOString().slice(0, 10));
      setTariffSource('Sample schedule, made up for practice');
      return setPractice(true);
    }
    if (kind === 'weather') return open(await rowsToFile(sampleWeatherRows(now), 'sample-weather-warnings.xlsx'));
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
      lanes: [...allLanes(), ...removed<Lane>(k.customRef.lanes)],
    };
  }, [k.customRef]);
  const review = useMemo(() => {
    if (!file) return null;
    const original = kind === 'orders' ? file.orderRows : file.rows;
    const originalParsed = kind === 'orders' ? orderTable(original) : toRecords(original);
    const raw = placeSource ? applyPlaceAliases(original, originalParsed.headers, originalParsed.records, map, PLACE_FIELDS[kind] ?? [], { ...placeSource.answers, ...localPlaceAliases[placeSource.id] }) : original;
    const parsed = kind === 'orders' ? orderTable(raw) : toRecords(raw);
    const h = raw.findIndex(row => parsed.headers.length === row.length && parsed.headers.every((v, i) => v === String(row[i] ?? '').trim()));
    const table: Table = { headers: parsed.headers, headerRow: h < 0 ? 1 : h + 1, rows: raw, skipped: [], records: parsed.records.length };
    const spec: CleanSpec = { dates: DATE_FIELDS[kind] ?? [], numbers: [] };
    const qs = questions(table, map, spec);
    const clean = cleanRows(table, map, spec, { ...placeSource?.answers, ...dateAnswers });
    const places = parsed.records.flatMap(({ row, r }) => (PLACE_FIELDS[kind] ?? []).flatMap(field => {
      const column = map[field], value = column ? r[column] : '';
      if (!value || value === '*' || /^(all|any|every lane)$/i.test(value) || resolveLocation(value)) return [];
      const choices = locationChoices(value);
      return [{ row, column, value, choices }];
    }));
    return { ...clean, qs, places };
  }, [file, kind, map, dateAnswers, placeSource, localPlaceAliases]);
  const result = useMemo(() => {
    if (!file) return null;
    const rows = review?.rows ?? (kind === 'orders' ? file.orderRows : file.rows);
    switch (kind) {
      case 'orders':
        return { kind, ...readOrders(rows, map, k.orders) } as const;
      case 'rates':
        return { kind, ...readRateCards(rows, map, k.rateCards, Date.now(), `Spreadsheet: ${file.name}`) } as const;
      case 'scores':
        return { kind, ...readScorecards(rows, map, file.name) } as const;
      case 'diesel':
        return { kind, ...readDiesel(rows, map) } as const;
      case 'market':
        return { kind, ...readMarket(rows, map) } as const;
      case 'tolls':
        return { kind, ...readTolls(rows, map) } as const;
      case 'products':
        return { kind, ...readProducts(file.rows, map, productMaster(k.events, k.canSimulate)) } as const;
      case 'tariff':
        return { kind, ...readTariff(file.rows, map) } as const;
      case 'weather':
        return { kind, ...readWarnings(rows, map, Date.now()) } as const;
      case 'clients':
        return { kind, ref: readClients(file.rows, map, known.clients) as RefRead<AnyRef> } as const;
      case 'parties':
        return { kind, ref: readParties(file.rows, map, known.parties) as RefRead<AnyRef> } as const;
      case 'sites':
        return { kind, ref: readSites(file.rows, map, known.sites) as RefRead<AnyRef> } as const;
      case 'lanes':
        return { kind, ref: readLanes(file.rows, map, { lanes: known.lanes, places: LOCATIONS, clients: CLIENTS }) as RefRead<AnyRef> } as const;
    }
  }, [file, kind, map, review, k.orders, k.rateCards, known, k.events, k.canSimulate]);
  const refR = result && 'ref' in result ? result.ref : null;
  const checked = !result ? null : refR ? { errors: refR.errors, rows: refR.rows } : 'errors' in result ? { errors: result.errors, rows: result.rows } : null;
  const check = checked ? { ...checked, errors: [...(review?.bad ?? []).map(x => ({ row: x.row, msg: x.msg })), ...checked.errors] } : null;
  const ready = !result ? 0 : refR ? refR.write.length : result.kind === 'orders' ? result.orders.length : result.kind === 'rates' ? result.cards.length : result.kind === 'scores' ? result.scores.length : result.kind === 'diesel' ? result.prices.length : result.kind === 'market' ? result.entries.length : result.kind === 'weather' ? result.warnings.length : result.kind === 'tolls' ? result.tolls.length : result.kind === 'products' ? result.products.length : result.kind === 'tariff' ? result.lines.length : 0;
  const missing = missingFields(map, kind);
  const allowed = isRef(kind) ? k.can(REF_EVENT[kind]) : kind === 'rates' ? k.can('RATECARD_PUBLISHED') : kind === 'orders' ? k.can('ORDER_CREATED') : kind === 'diesel' ? k.can('DIESEL_PRICE_SET') : kind === 'market' ? k.can('MARKET_FIGURES_IMPORTED') : kind === 'weather' ? k.can('WEATHER_WARNING_SET') : kind === 'tolls' ? k.can('TOLLS_SET') : kind === 'products' ? k.can('PRODUCTS_IMPORTED') : kind === 'tariff' ? k.can('TARIFF_IMPORTED') : k.can('CARRIER_SCORECARD_IMPORTED');
  const noun = isRef(kind) ? REF_NOUN[kind] : kind === 'orders' ? 'orders' : kind === 'rates' ? 'rate cards' : kind === 'diesel' ? 'diesel prices' : kind === 'market' ? 'market figures' : kind === 'weather' ? 'weather warnings' : kind === 'tolls' ? 'tolls' : kind === 'products' ? 'items' : kind === 'tariff' ? 'tariff lines' : 'scorecards';
  const action = isRef(kind) ? `Write ${ready} ${REF_NOUN[kind]}` : kind === 'orders' ? `Create ${ready} orders` : kind === 'rates' ? `Publish ${ready} rate cards` : kind === 'diesel' ? `Save ${ready} weekly diesel prices` : kind === 'market' ? `Save ${ready} market figures` : kind === 'weather' ? `Save ${ready} weather warnings` : kind === 'tolls' ? `Save ${ready} tolls` : kind === 'products' ? `Save ${ready} items` : kind === 'tariff' ? `Save ${ready} tariff lines` : `Record ${ready} scorecards`;

  const write = async () => {
    if (!result || !file || review?.bad.length) return;
    setBusy(true);
    setErr(null);
    try {
      if (refR) {
        const recs = refR.write.map((w) => w.rec);
        const label = `Spreadsheet: ${file.name}`;
        await k.importReference(result.kind === 'clients' ? { clients: recs as Client[] } : result.kind === 'parties' ? { parties: recs as Party[] } : result.kind === 'sites' ? { locations: recs as Location[] } : { lanes: recs as Lane[] }, label);
        const c = refR.counts;
        setMsg(`From ${file.name}: ${c.added} added, ${c.changed} changed, ${c.unchanged} left alone.`);
      } else if (result.kind === 'orders') {
        await k.createOrders(result.orders, 'csv');
        setMsg(`${result.orders.length} orders created from ${file.name}.`);
      } else if (result.kind === 'rates') {
        await k.publishCards(result.cards);
        setMsg(`${result.cards.length} rate cards published from ${file.name}.`);
      } else if (result.kind === 'weather') {
        await k.setWeatherWarnings(result.warnings, `Sheet: ${file.name}`.slice(0, 120));
        setMsg(`${result.warnings.length} weather warnings saved from ${file.name}. The radar lists them under Weather warned ahead.`);
      } else if (result.kind === 'diesel') {
        await k.setDieselPrices(result.prices, `Spreadsheet: ${file.name}`);
        setMsg(`${result.prices.length} weekly diesel prices saved from ${file.name}.`);
      } else if (result.kind === 'market') {
        // 200 figures to a document, each document one event (CLAUDE.md: batch events into documents)
        const entries = result.entries.map((e) => (practice ? { ...e, via: 'sample' as const } : e));
        for (let i = 0; i < entries.length; i += 200) {
          const part = entries.slice(i, i + 200);
          await k.record({ type: 'MARKET_FIGURES_IMPORTED', entries: part, label: `Spreadsheet: ${file.name}` }, 'market', `imp:${hash(part.map((e) => `${e.ref}:${e.value}`).join(','))}`);
        }
        setMsg(`${entries.length} market figures saved from ${file.name}. Freight spend, rate cards and tenders show them.`);
      } else if (result.kind === 'tolls') {
        await k.record({ type: 'TOLLS_SET', tolls: result.tolls, via: `Spreadsheet: ${file.name}`.slice(0, 120) }, 'shouldcost', `tolls:${hash(JSON.stringify(result.tolls))}:${Date.now()}`);
        setMsg(`${result.tolls.length} tolls saved from ${file.name}. The should-cost estimate uses them.`);
      } else if (result.kind === 'products') {
        for (const b of importBatches(result.products, `Spreadsheet: ${file.name}`)) await k.record(b.event, 'products', `${b.key}:${Date.now()}`);
        const c = result.counts;
        setMsg(`From ${file.name}: ${c.added} items added, ${c.changed} changed, ${c.unchanged} left alone. Load plans now pack them at their own size.`);
      } else if (result.kind === 'tariff') {
        const asOf = scheduleDate(tariffDate);
        if (asOf == null || !tariffSource.trim()) throw new Error('Give the date of the schedule and where it came from first.');
        const sample = practice && k.canSimulate;
        for (const b of tariffBatches(result.lines, { asOf, source: tariffSource.trim(), via: `Spreadsheet: ${file.name}`, sample })) await k.record(b.event, 'tariff', b.key);
        setMsg(`${result.lines.length} tariff lines saved from ${file.name}${sample ? ' as a sample schedule' : ''}. Landed cost now looks codes up at eight digits.`);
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

  const kindPicker = (
    <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="What the file holds">
      {kinds.map((x) => (
        <button key={x} role="radio" aria-checked={!whole && kind === x} onClick={() => choose(x)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', !whole && kind === x ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
          {SHEET_KINDS[x].label}
        </button>
      ))}
      {workbook && (
        <button role="radio" aria-checked={whole} onClick={() => (setWhole(true), setMsg(null))} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', whole ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
          Whole workbook
        </button>
      )}
    </div>
  );
  if (whole) return <WorkbookImport picker={kindPicker} known={known} />;

  return (
    <div className="scroll-y h-full">
      {head}
      <section className="space-y-3 border-b border-line bg-bg p-5" aria-label="Spreadsheet import">
        {kindPicker}
        <p className="max-w-3xl text-[12.5px] text-muted">
          {kind === 'orders' && 'One row per order line; rows with the same PO become one order. Orders are created as if typed in, and land in Orders for planning.'}
          {kind === 'rates' && 'One row per carrier, lane and equipment. Each lane becomes the next version of its rate card; other charges and free time on the current card are kept. Publishing rate cards needs an admin.'}
          {kind === 'market' && 'One row per figure: its source, our lane, the unit (40ft container, 20ft container, kg, trip, tonne, or index for a trend index), the value and the date it is for. A road figure can name a truck type. A trend index can be for every lane in a mode: put * as origin and destination. A figure for the same source, lane, unit, truck and day replaces the one there. Market figures are internal.'}
          {kind === 'weather' && 'One row per warning: the region, the places it covers (or a centre and radius), what is coming, its level (yellow, orange or red), the dates it holds and who issued it. A region with no places is matched to places by name. The same warning imported again changes nothing. Saving needs a contributor or an admin.'}
          {kind === 'diesel' && 'One row per week: a date in the week and the diesel price in ₹ per litre. A week starts on Monday; a price for a week already entered replaces it. The fuel clauses on rate cards use these. A row with a place is that place’s own price, used only by the should-cost estimate. Saving needs an admin.'}
          {kind === 'tolls' && 'One row per lane and truck: where it starts and ends, the truck, the total toll for one trip in ₹, the number of plazas and the day the fees were checked. A toll already entered for the lane and truck is replaced. The should-cost estimate uses these. Saving needs an admin.'}
          {kind === 'products' && 'One row per item: its SKU, package type, length, width and height (metres, or the unit in the column name), gross weight of one package, units per package, whether it stacks and how high, this side up and fragile. An item with no size yet can name its type of goods, and load plans use that type\'s guess, marked as an assumption. A row for an item already here replaces what it gives and keeps the rest; a row that says the same is left alone. Saving needs a contributor or an admin.'}
          {kind === 'tariff' && 'One row per tariff item from the schedule you downloaded (the OS never fetches it): the eight-digit code, the basic duty as a percentage or Free, the IGST, and whether the social welfare surcharge applies (yes, at 10% of the basic duty, unless the row says otherwise). Heading rows with no rate are skipped. A specific duty (an amount per unit) is refused. Give the date of the schedule and where it came from: rates change with every budget, and the date is shown wherever a rate is used. Saving needs an admin.'}
          {kind === 'scores' && 'The carrier’s own figures for a period. They are kept beside the scores the OS works out from delivered legs, invoices and tenders, and never mixed into them.'}
          {isRef(kind) && `${REF_HELP[kind]} ${kind === 'lanes' ? 'A lane with the id of one already here replaces it' : 'A row with the Id, code or name of a record already here updates it'}; rows that match exactly are left alone. Writing needs an admin.`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            Choose a spreadsheet
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Spreadsheet file" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
          </label>
          {k.canSimulate && <Btn onClick={sample}>Try a sample file</Btn>}
          {isRef(kind) && (
            <>
              <Btn kind="line" onClick={() => downloadWorkbook(kind === 'lanes' ? laneTemplate() : refTemplate(kind))}>
                Download a blank template
              </Btn>
              <Btn kind="line" onClick={() => downloadWorkbook(kind === 'lanes' ? laneSheet(allLanes(), k.canSimulate) : refSheet(kind, kind === 'clients' ? CLIENTS : kind === 'parties' ? PARTIES : LOCATIONS, k.canSimulate))}>
                Export what is here
              </Btn>
            </>
          )}
          {file && <span className="text-[12.5px] text-muted">{file.name} · {(kind === 'orders' ? orderTable(file.orderRows) : toRecords(file.rows)).records.length} rows</span>}
        </div>
        {kind === 'tariff' && (
          <div className="flex flex-wrap items-end gap-2 text-[12px]">
            <label className="flex flex-col">
              Date of the schedule
              <input type="date" className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" aria-label="Date of the schedule" value={tariffDate} onChange={(e) => setTariffDate(e.target.value)} />
            </label>
            <label className="flex flex-col">
              Where it came from
              <input className="h-7 w-80 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" aria-label="Where the schedule came from" placeholder="e.g. CBIC customs tariff, as amended by the Finance Act" value={tariffSource} onChange={(e) => setTariffSource(e.target.value)} />
            </label>
            {(!tariffDate || !tariffSource.trim()) && <span className="text-muted">Both are needed before saving.</span>}
          </div>
        )}
        {k.canSimulate && <p className="text-[12px] text-amber">Practice workspace: sample files hold made-up {isRef(kind) ? 'records' : kind === 'diesel' ? 'diesel prices' : kind === 'market' ? 'market figures, marked as practice' : kind === 'weather' ? 'weather warnings' : kind === 'tolls' ? 'tolls' : kind === 'products' ? 'items with sample sizes' : kind === 'tariff' ? 'tariff rates, saved as a sample schedule' : 'orders, rates and scores'}.</p>}
        {err && <p className="text-[12.5px] text-red">{err}</p>}
        {msg && <p className="text-[12.5px] text-ok" role="status">{msg}</p>}
      </section>

      {file && result && check && (
        <>
          <section className="border-b border-line bg-bg p-5" aria-label="Column mapping">
            <h2 className="mb-2 text-section font-semibold">Columns</h2>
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

          <section className="border-b border-line bg-bg p-5" aria-label="Place aliases">
            <h2 className="font-semibold">Place aliases</h2>
            <label className="mt-2 block text-[12.5px]">Source for remembered place aliases <select className={sel} value={placeSourceId} onChange={e => { setPlaceSourceId(e.target.value); setRememberPlace(false); }}><option value="">Do not use a saved source</option>{placeSources.map(s => <option key={s.id} value={s.id}>{s.name} ({s.holds})</option>)}</select></label>
            {!placeSource && (kind === 'orders' || kind === 'rates') && <div className="mt-2 flex flex-wrap items-end gap-2"><label>New source name <input className={sel} value={placeSourceName} onChange={e => setPlaceSourceName(e.target.value)} maxLength={80} /></label><Btn disabled={busy || !k.canWrite || !k.can('DATA_SOURCE_SET') || !placeSourceName.trim()} onClick={() => {
              const holds = kind === 'orders' ? 'orders' : 'rates', name = placeSourceName.trim(), id = sourceId(holds, name), existing = placeSources.find(s => s.id === id);
              if (existing) { setPlaceSourceId(existing.id); return; }
              const src: DataSource = { id, name, holds, mapping: map, answers: {} };
              setBusy(true);
              void k.record({ type: 'DATA_SOURCE_SET', dataSource: src }, 'feeds', `src:${id}:${Date.now()}`).then(() => setPlaceSourceId(id), x => setErr((x as Error).message)).finally(() => setBusy(false));
            }}>Create source</Btn></div>}
          </section>
          {review && (review.qs.length > 0 || review.places.length > 0) && <section className="border-b border-line bg-bg p-5" aria-label="Confirm dates and places">
            <h2 className="font-semibold">Confirm dates and places</h2>
            {review.qs.map(q => <label key={q.id} className="mt-2 block text-[12.5px]">{q.ask} <span className="text-muted">{q.detail}</span>
              <select className={sel} value={dateAnswers[q.id] ?? placeSource?.answers[q.id] ?? ''} onChange={e => setDateAnswers(a => ({ ...a, [q.id]: e.target.value }))}>
                <option value="">Choose a date order</option>{q.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>)}
            {review.places.length > 0 && <label className="mt-2 block text-[12.5px]"><input type="checkbox" checked={samePlaceInFile} onChange={e => setSamePlaceInFile(e.target.checked)} /> Use a chosen place for the same text elsewhere in this file</label>}
            {placeSource && <label className="mt-2 block text-[12.5px]"><input type="checkbox" checked={rememberPlace} disabled={!k.canWrite || !k.can('DATA_SOURCE_SET')} onChange={e => setRememberPlace(e.target.checked)} /> Remember chosen places for future files from {placeSource.name}</label>}
            {review.places.map(p => {
              const key = `${p.row}:${p.column}`;
              const pick = (id: string) => {
                if (!id || !file || busy) return;
                const isOrder = kind === 'orders', raw = isOrder ? file.orderRows : file.rows;
                const sourceHeaders = (isOrder ? orderTable(raw) : toRecords(raw)).headers;
                const column = sourceHeaders.indexOf(p.column);
                if (column < 0) return;
                const next = raw.map(row => [...row]);
                next[p.row - 1][column] = id;
                if (samePlaceInFile) for (const other of review.places) {
                  if (other.value.trim().toLowerCase() !== p.value.trim().toLowerCase()) continue;
                  const j = sourceHeaders.indexOf(other.column);
                  if (j >= 0) next[other.row - 1][j] = id;
                }
                setFile(isOrder ? { ...file, orderRows: next } : { ...file, rows: next });
                if (rememberPlace && placeSource && k.canWrite && k.can('DATA_SOURCE_SET')) {
                  const key = placeAliasKey(p.value);
                  const existing = { ...placeSource.answers, ...localPlaceAliases[placeSource.id] };
                  const saved = Object.keys(existing).filter(x => x.startsWith('place-alias:'));
                  if (p.value.trim().length > 160 || (!existing[key] && saved.length >= 100)) return setErr('This source can keep at most 100 place aliases, each at most 160 characters.');
                  const { by: _by, at: _at, ...src } = placeSource;
                  const answers = { ...existing, [key]: id };
                  setBusy(true);
                  void k.record({ type: 'DATA_SOURCE_SET', dataSource: { ...src, answers } }, 'feeds', `src:${src.id}:${Date.now()}`).then(() => setLocalPlaceAliases(all => ({ ...all, [src.id]: Object.fromEntries(Object.entries(answers).filter(([name]) => name.startsWith('place-alias:'))) })), x => setErr((x as Error).message)).finally(() => setBusy(false));
                }
              };
              return <div key={key} className="mt-2 text-[12.5px]"><label>Row {p.row}: “{p.value}” could be
                <select className={sel} value="" disabled={busy} onChange={e => pick(e.target.value)}><option value="">Choose a place</option>{p.choices.map(id => <option key={id} value={id}>{LOC[id]?.name ?? id} ({LOC[id]?.code ?? id})</option>)}</select>
              </label><label>Or enter an exact place code <input className={sel} value={placeInputs[key] ?? ''} onChange={e => setPlaceInputs(a => ({ ...a, [key]: e.target.value }))} /></label>
              <Btn disabled={busy || !resolveLocation(placeInputs[key])} onClick={() => pick(resolveLocation(placeInputs[key]) ?? '')}>Use this place</Btn></div>;
            })}
          </section>}
          <section className="border-b border-line bg-bg p-5" aria-label="Check">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[13px] font-semibold">
                {refR ? `${refR.counts.added} to add, ${refR.counts.changed} to change, ${refR.counts.unchanged} left alone, from ${check.rows} rows` : `${ready} ${noun} ready from ${check.rows} rows`}
              </span>
              <span className={cx('text-[12.5px]', check.errors.length ? 'text-red' : 'text-muted')}>{check.errors.length ? `${check.errors.length} problems; those rows are left out` : 'no problems found'}</span>
              <Btn kind="solid" disabled={!ready || busy || !allowed || !k.canWrite || !!review?.bad.length || (kind === 'tariff' && (scheduleDate(tariffDate) == null || !tariffSource.trim()))} onClick={write} title={allowed ? undefined : 'Your role cannot write these'}>
                {action}
              </Btn>
              {!allowed && <span className="text-[12px] text-muted">{kind === 'weather' || kind === 'products' ? 'Needs a contributor or an admin.' : 'Needs an admin.'}</span>}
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
              <h2 className="mb-2 text-section font-semibold">What will be written</h2>
              <table className="w-full max-w-5xl text-[12.5px]">
                <tbody>
                  {refR &&
                    refR.write.slice(0, 50).map((w) => (
                      <tr key={w.rec.id} className="border-b border-line2">
                        <td className="tnum w-16 py-1 text-muted">row {w.row}</td>
                        <td>{recName(w.rec)}</td>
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
                        <td>{Object.entries(c.base).map(([eq, v]) => `${rateMoney(v, c.ccy)} per ${c.basis}${eq === '*' ? '' : ` (${eq})`}`).join(', ')}</td>
                        <td>
                          version {c.version}
                          {result.kept[c.id] && <span className="text-muted"> · kept from the current card: {result.kept[c.id].map((x) => (x === '*' ? 'any equipment' : x)).join(', ')}</span>}
                        </td>
                        <td>{day(c.validFrom)} to {day(c.validTo)}</td>
                      </tr>
                    ))}
                  {result.kind === 'weather' &&
                    result.warnings.slice(0, 60).map((w) => (
                      <tr key={w.id} className="border-b border-line2">
                        <td className="py-1">{WEATHER_KIND_LABEL[w.kind]} ({w.level})</td>
                        <td>
                          {w.region}: {w.places.map((p) => LOC[p]?.name ?? p).join(', ') || 'the area given'}
                          {result.named[w.region] && <span className="text-muted"> · matched by name</span>}
                        </td>
                        <td className="tnum">{windowText(w.from, w.to)}</td>
                        <td>{w.source}</td>
                      </tr>
                    ))}
                  {result.kind === 'diesel' &&
                    result.prices.slice(0, 60).map((p) => (
                      <tr key={`${p.place ?? ''}|${p.weekStart}`} className="tnum border-b border-line2">
                        <td className="py-1">Week of {weekLabel(p.weekStart)}</td>
                        <td>₹{p.inrPerL.toFixed(2)} per litre</td>
                        <td>{p.place ? `at ${LOC[p.place]?.name ?? p.place}, for the should-cost estimate` : ''}</td>
                      </tr>
                    ))}
                  {result.kind === 'products' &&
                    result.products.slice(0, 60).map((p) => (
                      <tr key={p.sku} className="tnum border-b border-line2">
                        <td className="mono py-1">{p.sku}</td>
                        <td>{p.description ?? ''}</td>
                        <td>{p.l != null ? `${p.pack ?? 'carton'}, ${p.l} × ${p.w} × ${p.h} m` : `no size: guess for ${p.category}`}</td>
                        <td>{p.grossKg != null ? `${p.grossKg} kg` : ''}</td>
                        <td>{p.unitsPer != null ? `${p.unitsPer} a package` : ''}</td>
                        <td>{p.maxStack != null ? (p.maxStack > 1 ? `${p.maxStack} high` : 'no stacking') : ''}</td>
                      </tr>
                    ))}
                  {result.kind === 'tariff' &&
                    result.lines.slice(0, 60).map((l) => (
                      <tr key={l.code} className="tnum border-b border-line2">
                        <td className="mono py-1">{tariffCode(l.code)}</td>
                        <td>{l.description ?? ''}</td>
                        <td>basic duty {Math.round(l.bcd * 10000) / 100}%</td>
                        <td>IGST {Math.round(l.igst * 10000) / 100}%</td>
                        <td>{l.sws ? `surcharge ${Math.round(l.sws * 10000) / 100}% of the basic duty` : 'no surcharge'}</td>
                        <td>{l.unit ?? ''}</td>
                      </tr>
                    ))}
                  {result.kind === 'tolls' &&
                    result.tolls.slice(0, 60).map((t) => (
                      <tr key={`${t.from}|${t.to}|${t.truck}`} className="tnum border-b border-line2">
                        <td className="py-1">{LOC[t.from]?.name ?? t.from} → {LOC[t.to]?.name ?? t.to}</td>
                        <td>{t.truck}</td>
                        <td>{fmtMoney(t.inrPerTrip, 'INR')} a trip</td>
                        <td>{t.plazas != null ? `${t.plazas} plazas` : ''}</td>
                        <td>checked {day(t.checkedAt)}</td>
                      </tr>
                    ))}
                  {result.kind === 'market' &&
                    result.entries.slice(0, 60).map((e) => (
                      <tr key={e.ref} className="tnum border-b border-line2">
                        <td className="py-1">{e.source}</td>
                        <td>{e.from === '*' ? `every ${e.mode ?? ''} lane` : `${LOC[e.from]?.name ?? e.from} → ${LOC[e.to]?.name ?? e.to}`}</td>
                        <td>{e.unit === 'index' ? `index ${e.value}${e.basePeriod ? ` (${e.basePeriod})` : ''}` : `${rateMoney(e.value, e.ccy)} per ${e.unit}${e.truck ? ` (${e.truck})` : ''}`}</td>
                        <td>{day(e.asOf)}</td>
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

type Known = { clients: RefKnown<Client>; parties: RefKnown<Party>; sites: RefKnown<Location>; lanes: (Lane & { removed?: boolean })[] };
const WB_KINDS: ImportKind[] = ['clients', 'parties', 'sites', 'lanes'];

/** A whole workbook of reference sheets at once: each sheet is recognised by its name or columns, the sites it adds
 *  count for its lanes, and everything that passes is written together, sites before lanes. */
function WorkbookImport({ picker, known }: { picker: React.ReactNode; known: Known }) {
  const k = useKernel();
  const [file, setFile] = useState<{ name: string; sheets: { name: string; rows: string[][] }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const r = useMemo(() => (file ? readWorkbook(file.sheets, known) : null), [file, known]);
  const reads = r ? { clients: r.clients, parties: r.parties, sites: r.sites, lanes: r.lanes } : null;
  const ready = reads ? WB_KINDS.reduce((n, x) => n + reads[x].write.length, 0) : 0;
  const allowed = WB_KINDS.every((x) => k.can(REF_EVENT[x]));
  const open = async (f: File) => {
    setErr(null);
    setMsg(null);
    try {
      setFile({ name: f.name, sheets: await readFileSheets(f) });
    } catch {
      setErr('That file couldn’t be read. Use Excel (.xlsx) or CSV.');
    }
  };
  const write = async () => {
    if (!r || !file) return;
    setBusy(true);
    setErr(null);
    try {
      await k.importReference({ clients: r.clients.write.map((w) => w.rec), parties: r.parties.write.map((w) => w.rec), locations: r.sites.write.map((w) => w.rec), lanes: r.lanes.write.map((w) => w.rec) }, `Spreadsheet: ${file.name}`);
      setMsg(`From ${file.name}: ${WB_KINDS.filter((x) => reads![x].rows).map((x) => `${REF_NOUN[x]} ${reads![x].counts.added} added, ${reads![x].counts.changed} changed, ${reads![x].counts.unchanged} left alone`).join('; ')}.`);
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
        {picker}
        <p className="max-w-3xl text-[12.5px] text-muted">
          A workbook with a sheet each for clients, carriers and warehouses, sites, and lanes, as the templates have them. Each sheet is recognised by its name or its columns, and its columns are matched by name; to check a sheet&apos;s columns by hand, import it on its own. Sites the workbook adds count for its lanes, and sites are written before lanes. Writing needs an admin.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            Choose a workbook
            <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Workbook file" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
          </label>
          {file && <span className="text-[12.5px] text-muted">{file.name}</span>}
        </div>
        {err && <p className="text-[12.5px] text-red">{err}</p>}
        {msg && <p className="text-[12.5px] text-ok" role="status">{msg}</p>}
      </section>
      {r && reads && (
        <section className="bg-bg p-5" aria-label="Check">
          <table className="mb-3 w-full max-w-3xl text-[12.5px]" aria-label="Sheets">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Sheet</th>
                <th className="font-normal">Read as</th>
                <th className="font-normal">To add</th>
                <th className="font-normal">To change</th>
                <th className="font-normal">Left alone</th>
              </tr>
            </thead>
            <tbody>
              {r.sheets.map((sh) => (
                <tr key={sh.name} className="tnum border-b border-line2">
                  <td className="py-1">{sh.name}</td>
                  <td>{sh.kind ? REF_TITLE[sh.kind] : <span className="text-red">not recognised</span>}</td>
                  <td>{sh.kind ? reads[sh.kind].counts.added : ''}</td>
                  <td>{sh.kind ? reads[sh.kind].counts.changed : ''}</td>
                  <td>{sh.kind ? reads[sh.kind].counts.unchanged : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-3">
            <span className={cx('text-[12.5px]', r.errors.length ? 'text-red' : 'text-muted')}>{r.errors.length ? `${r.errors.length} problems; those rows are left out` : 'no problems found'}</span>
            <Btn kind="solid" disabled={!ready || busy || !allowed || !k.canWrite} onClick={write} title={allowed ? undefined : 'Your role cannot write these'}>
              {`Write ${ready} records`}
            </Btn>
            {!allowed && <span className="text-[12px] text-muted">Needs an admin.</span>}
          </div>
          {r.errors.length > 0 && (
            <table className="mt-2 w-full max-w-3xl text-[12.5px]" aria-label="Problems by row">
              <thead className="text-left text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="w-40 py-1 font-normal">Sheet</th>
                  <th className="w-16 font-normal">Row</th>
                  <th className="font-normal">Problem</th>
                </tr>
              </thead>
              <tbody>
                {r.errors.map((e, i) => (
                  <tr key={i} className="border-b border-line2">
                    <td className="py-1">{e.sheet}</td>
                    <td className="tnum">{e.row}</td>
                    <td className="text-red">{e.msg}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
