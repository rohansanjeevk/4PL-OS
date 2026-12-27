// The spreadsheets in a new client's pile (#1384): what each one is, and which column is which, in the words people
// really use at the top of a column. The cells are then read by sheetclean.ts, as in "Connect your data".
import { PROSPECT_FIELDS } from './prospect';
import { column, findTable, readDate, suggestMatches, unitIn, type CleanSpec, type Match, type Table } from './sheetclean';
import { SHIPMENT_FIELDS, SHIPMENT_SPEC } from './shipsheet';
import { SHEET_KINDS, type Field, type SheetMapping } from './sheets';

/** A text file of cells: commas, semicolons, tabs or bars, whichever its lines use. Blank lines keep their row number. */
export function cellsOf(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = t.split('\n').filter((l) => l.trim()).slice(0, 30);
  const bare = lines.map((l) => l.replace(/"[^"]*"/g, ''));
  const sep = [',', ';', '\t', '|'].map((c) => ({ c, n: bare.filter((l) => l.includes(c)).length * 1000 + bare.reduce((n, l) => n + l.split(c).length, 0) })).sort((a, b) => b.n - a.n)[0].c;
  // a comma inside numbers must not beat the semicolons between the cells
  const by = bare.filter((l) => l.split(';').length > 2).length > bare.length / 2 ? ';' : sep;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) (quoted = true), (cell = '');
    else if (ch === by) row.push(cell.trim()), (cell = '');
    else if (ch === '\n') rows.push([...row, cell.trim()]), (row = []), (cell = '');
    else cell += ch;
  }
  if (cell.trim() || row.length) rows.push([...row, cell.trim()]);
  return rows;
}

const more = (fields: Field[], extra: Record<string, string[]>, required?: string[]): Field[] => fields.map((f) => ({ ...f, aliases: [...f.aliases, ...(extra[f.key] ?? [])], ...(required ? { required: required.includes(f.key) } : {}) }));
const SITE_FIELDS: Field[] = [
  ...more(SHEET_KINDS.sites.fields, { name: ['hub', 'hub name', 'store', 'store name', 'warehouse', 'warehouse name', 'branch', 'facility', 'place name', 'delivery point', 'outlet', 'outlet name', 'drop point', 'depot', 'depot name', 'godown', 'godown name', 'yard', 'name of unit', 'premises', 'stock point', 'stocking point', 'unit', 'unit name', 'place', 'location', 'location name', 'plant', 'plant name', 'factory', 'establishment', 'address name', 'our place', 'door', 'point'], country: ['land', 'emirate country', 'state country', 'country region'], kind: ['category', 'what it is'] }, ['name']),
  { key: 'city', label: 'City', aliases: ['city', 'town', 'city town', 'site city', 'location city', 'city name', 'near', 'at', 'postcode and town', 'town and postcode', 'zip and city', 'city and pin', 'city pin', 'town village', 'city state'] },
  { key: 'address', label: 'Address', aliases: ['address', 'full address', 'where', 'street address', 'site address', 'postal address', 'where it is', 'located at', 'situated at', 'address line', 'plot', 'street', 'area'] },
];
const PLANNED: Field = { key: 'planned', label: 'Planned date', aliases: ['planned date', 'plan date', 'planned', 'scheduled date', 'schedule date', 'shipment date', 'date'] };
export type TableKind = 'rates' | 'shipments' | 'orders' | 'sites' | 'carriers' | 'invoices';
export const TABLE: Record<TableKind, { fields: Field[]; spec: CleanSpec }> = {
  rates: {
    fields: more(SHEET_KINDS.rates.fields, {
      carrier: ['haulier', 'hauler', 'shipping line', 'line', 'liner', 'airline', 'trucker', 'service provider', 'logistics partner', 'supplier', 'vendor name', 'operator', 'contractor', 'provider', 'freight provider', 'moved by', 'truck by', 'truck operator', 'awarded to', 'company'],
      origin: ['out of', 'loading', 'load at', 'loading city', 'from city', 'source', 'from place', 'port of loading', 'load port', 'loading port', 'pick up', 'pickup', 'pick up point', 'pickup point', 'loading point', 'ldg point', 'ex', 'origin port city', 'start point', 'loading at'],
      destination: ['into', 'end point', 'unloading at', 'unloading', 'unload at', 'unloading city', 'to city', 'to place', 'port of discharge', 'discharge port', 'delivery', 'drop', 'drop point', 'unloading point', 'unldg point', 'dest', 'discharge', 'destination port city'],
      rate: ['ocean freight', 'sea freight', 'air freight', 'road freight', 'base freight', 'tariff', 'cost', 'all in', 'freight rs', 'quoted freight'],
      equipment: ['equipment type', 'container size', 'size', 'vehicle size', 'type of vehicle', 'box', 'body type', 'body', 'eqpt', 'truck size', 'vehicle type and size', 'veh', 'vehicle', 'ctr', 'unit type', 'truck class', 'container'],
      validFrom: ['from date', 'w e f', 'with effect from', 'start date', 'valid', 'applicable from', 'date from', 'good from', 'eff', 'applies from', 'starts', 'wef', 'effective from', 'start date', 'price valid from', 'first day'],
      validTo: ['till date', 'valid upto', 'valid up to', 'valid through', 'end date', 'upto', 'applicable till', 'date to', 'to date', 'good till', 'exp', 'applies to', 'ends', 'up to', 'effective to', 'price valid to', 'last day'],
      currency: ['curr', 'ccy', 'money'],
      basis: ['uom', 'for each', 'charged per', 'rate unit'],
    }),
    spec: { dates: ['validFrom', 'validTo'], numbers: ['rate'], currency: 'currency' },
  },
  // the undated "planned date" is offered before the readers' own dates, so it is never taken for one of them
  shipments: {
    fields: [PLANNED, ...more(SHIPMENT_FIELDS, {
      ref: ['shipment reference', 'reference no', 'reference number', 'trip', 'trip no', 'trip number', 'trip ref', 'truck job', 'truck job no', 'truck run', 'despatch no', 'dispatch no', 'dispatch id', 'run no', 'run', 'run id', 'movement', 'movement no', 'movement id', 'consignment id', 'load no', 'load', 'move no', 'job', 'load id', 'docket', 'docket no', 'gr no', 'consignment', 'cons', 'our ref', 'board no', 'sl lr', 'lr sl'],
      carrier: ['hauler', 'haulier', 'logistics partner', 'service provider', 'operator', 'contractor', 'provider', 'moved by', 'truck by', 'trucker', 'company', 'line', 'liner', 'shipping line', 'airline'],
      origin: ['out of', 'loading', 'loading city', 'load at', 'loading point', 'ldg point', 'ex', 'pick up point', 'pickup point', 'origin port city', 'start point', 'loading at'],
      destination: ['into', 'end point', 'unloading at', 'unloading', 'unloading city', 'unload at', 'unloading point', 'unldg point', 'dest', 'discharge', 'drop point', 'to depot', 'destination port city'],
      depart: ['flies', 'flies on', 'flight date', 'fly', 'sailing', 'sailing on', 'planned loading', 'planned sailing', 'planned departure date', 'loading day', 'load date', 'loads', 'rolls', 'sets off', 'dispatch', 'dispatch on', 'pick up', 'pickup', 'loading on', 'leaves', 'leaving', 'collection', 'collection date', 'planned pick up', 'planned dispatch', 'start', 'depart', 'gate out', 'load on', 'loads on', 'sails', 'leaves sails', 'gate out date', 'out', 'leaving', 'loading date'],
      arrive: ['lands', 'lands plan', 'lands on', 'landing', 'landing date', 'berths', 'planned landing', 'planned unloading', 'unloads', 'unloading date', 'arrive', 'arrives', 'slot', 'slot date', 'delivery on', 'deliver on', 'due', 'due on', 'deliver by', 'planned delivery date', 'reach by', 'expected', 'expected on', 'expected arrival', 'must arrive by', 'due in', 'to reach by', 'appointment', 'expected at depot', 'planned at destination', 'arriving', 'reaching on', 'on site date', 'planned end', 'delivery due', 'in', 'comes in'],
    })],
    spec: { ...SHIPMENT_SPEC, dates: ['planned', ...SHIPMENT_SPEC.dates] },
  },
  orders: {
    fields: more(SHEET_KINDS.orders.fields, {
      po: ['order id', 'sales order', 'sales order no', 'so', 'so no', 'so number', 'sto', 'sto no', 'sto number', 'order reference', 'client po', 'customer po', 'indent', 'indent no', 'schedule no', 'schedule number', 'requisition', 'requisition no', 'po ref no', 'indent ref', 'depot order', 'export order', 'call off', 'pi no', 'pi number', 'proforma no', 'proforma', 'job order', 'work order no', 'order ref', 'our order', 'sale contract', 'do no', 'do number', 'delivery order', 'delivery order no', 'delivery order number'],
      destination: ['destination city', 'to hub', 'to store', 'to site', 'to city', 'city', 'town', 'deliver at', 'ship to city', 'delivery city'],
      origin: ['from hub', 'from site', 'from city', 'source'],
      ready: ['dispatch by', 'dispatch on', 'dispatch date', 'ex works date', 'ready from', 'available from', 'ship by', 'ship date'],
      required: ['needed on', 'needed by', 'required on', 'due on', 'in store date', 'arrive by', 'need by', 'delivery on', 'deliver on', 'date required', 'delivery by', 'expected delivery', 'wanted', 'need date'],
      weight: ['gross kg', 'gross kgs', 'wt kgs', 'weight kgs', 'kgs', 'gross mass kg', 'wt', 'weight in kg', 'total weight', 'total weight kg', 'gross mass', 'gw', 'gross weight in kg', 'gross weight mt', 'gross wt mt', 'weight mt', 'weight tonnes', 'weight t', 'gross kilos', 'kilos', 'kilograms', 'g w', 'g wt', 'gr wt', 'total kg', 'total kgs', 'gross tonnes', 'tonnes', 'weight in tonnes', 'weight in mt', 'load kg'],
    }, ['po', 'weight']).concat({ key: 'weightUnit', label: 'Weight unit', aliases: ['weight unit', 'uom', 'unit', 'unit of measure', 'wt unit'] }),
    spec: { dates: ['ready', 'required'], numbers: ['qty', 'weight', 'volume'], weight: 'weight', unitField: 'weightUnit' },
  },
  sites: { fields: SITE_FIELDS, spec: { dates: [], numbers: ['lat', 'lon'] } },
  carriers: { fields: SHEET_KINDS.parties.fields, spec: { dates: [], numbers: [] } },
  invoices: { fields: PROSPECT_FIELDS.invoices.fields, spec: { dates: ['date', 'serviceDate'], numbers: [] } },
};
/** The fields the setup rests on. A column that may be another field is left alone: asking about it would only be noise. */
export const USED: Record<TableKind, string[]> = {
  rates: ['carrier', 'origin', 'destination', 'rate', 'mode', 'currency', 'basis', 'equipment', 'validFrom', 'validTo'],
  shipments: ['planned', 'ref', 'client', 'mode', 'origin', 'destination', 'depart', 'arrive', 'departed', 'arrived', 'delivered', 'status', 'weight', 'weightUnit', 'carrier', 'container', 'lr', 'mbl', 'mawb', 'booking'],
  orders: ['po', 'client', 'origin', 'destination', 'ready', 'required', 'weight', 'weightUnit'],
  sites: ['name', 'kind', 'code', 'country', 'lat', 'lon', 'city', 'address'],
  carriers: ['name', 'kind', 'code'],
  invoices: PROSPECT_FIELDS.invoices.fields.map((f) => f.key),
};
/** Fields nobody is asked about when their column's name is only close: the setup does without them. */
const QUIET = new Set(['address', 'client', 'mode', 'status', 'weightUnit', 'departed', 'arrived', 'code', 'equipment', 'container', 'lr', 'mbl', 'mawb', 'booking']);

// ---------------- what a heading says besides its name ----------------
const RATE_HEAD = /^(?:rs|inr|usd|eur|us\$|[₹$€])\.?$|^(?:(?:base|freight|trip|contract|agreed|our)\s+)*(?:rate|freight|price|tariff|cost|charges?)\b|^(?:in\s+)?(?:[a-z]{3}|rs)\s+(?:per|a)\s+(?:trip|container|kg|truck)\b/i;
export const perIn = (s: string): 'container' | 'kg' | 'trip' | undefined => {
  const m = /(?:\bper\s+(?:full\s+)?|\/\s*|\ba\s+|\bfor\s+(?:one|each|every|1|a)\s+(?:full\s+)?(?:\d{1,2}(?:\.\d)?\s?(?:t|mt|ton(?:ne)?s?|ft|feet)\s+)?|\beach\s+)(trip|truck|load|vehicle|trailer|lorry|container|cntr|box|kg|kgs|kilo)\b/i.exec(s);
  return !m ? undefined : /^(?:trip|truck|load|vehicle|trailer|lorry)/i.test(m[1]) ? 'trip' : /^k/i.test(m[1]) ? 'kg' : 'container';
};
export const ccysIn = (s: string) => [...new Set([/₹|\binr\b|\brs\b|\brupees\b/i.test(s) && 'INR', /\busd\b|us\$|\bdollars\b/i.test(s) && 'USD', /€|\beur\b|\beuros?\b/i.test(s) && 'EUR'].filter(Boolean) as string[])];
/** A column named after a container or truck size holds the rates for that size. */
export const sizeIn = (h: string): string | undefined => {
  const m = /^\s*(?:rate\s+)?(20|40|45)\s*(?:'|’|ft|feet|foot)?\s*(gp|dv|dc|std|hc|hq|rf|reefer|high cube|container|trailer)?\s*(?:\(.*\))?\s*$/i.exec(h);
  return m && (m[2] || /ft|'|’|foot|feet/i.test(h)) ? h.replace(/^\s*rate\s+/i, '').replace(/\(.*\)/, '').trim() : undefined;
};

/** Currencies people write that the OS does not price in (audit.ts keeps rupees, dollars and euros). */
export const otherCcy = (s: string) => /\b(AED|SAR|QAR|OMR|KWD|BHD|GBP|CNY|RMB|SGD|JPY|CHF|AUD|CAD|LKR|BDT|NPR|ZAR|KES|THB|VND|IDR|MYR|TRY|PLN|SEK|DKK|NOK)\b|£/i.exec(s)?.[0].toUpperCase().replace('£', 'GBP');
/** "ETA (dd/mm/yyyy)": the heading says how its dates are written. */
export const styleIn = (h: string) => (/\bdd?\s*[-/.]\s*mm?\b/i.test(h) ? ('dmy' as const) : /\bmm?\s*[-/.]\s*dd?\b/i.test(h) ? ('mdy' as const) : undefined);
const aDate = (v: string) => !/^\d+(?:\.\d+)?$/.test(v.trim()) && !!(readDate(v, 'dmy').iso ?? readDate(v, 'mdy').iso);
const dated = (t: Table, h: string) => { const c = column(t, h).slice(0, 30); return c.length > 0 && c.filter((x) => aDate(x.v)).length > c.length / 2; };
/** Columns of dates, or of codes that never repeat, that no field took: offered when a field the setup needs was not found. */
export const spare = (t: Table, taken: string[], what: 'dates' | 'codes') =>
  t.headers.filter((h) => h && !taken.includes(h)).filter((h) => {
    if (what === 'dates') return dated(t, h);
    const v = column(t, h).map((x) => x.v);
    return v.length > 0 && !dated(t, h) && new Set(v).size === v.length && v.every((x) => /\d/.test(x) && /^[A-Za-z0-9][A-Za-z0-9 /_.-]{2,30}$/.test(x));
  });
/** Columns of a rate sheet that nothing took and that change from row to row: the rate may depend on them. */
export const unread = (t: Table, taken: string[]) =>
  t.headers.filter((h) => h && !taken.includes(h) && !/\b(?:remarks?|rmk|notes?|comments?|info|flag|tag|sr|sl|s\.?\s?no|no|serial|simulated|made|contact|phone|email|source|transit|days)\b/i.test(h) && new Set(column(t, h).map((x) => x.v)).size > 1);

/** A weight or a price for one piece, not for the row. */
export const EACH = /\bper\s+(?!row|order|line)\w+|\/\s*(?:pallet|bag|crate|carton|box|piece|pc)\b/i;
/** Columns of figures under a heading that speaks of money. */
export const moneyCols = (t: Table) => t.headers.filter((h) => h && /\b(?:rates?|freight|prices?|tariff|cost|all[- ]?in|quoted?|quote)\b/i.test(h) && !/%|\b(?:type|basis|unit|min|minimum)\b/i.test(h) && (() => { const v = column(t, h).slice(0, 30); return v.length > 0 && v.filter((x) => /^\D{0,5}[\d,.]+\D{0,3}$/.test(x.v) && !aDate(x.v)).length > v.length * 0.6; })());
export interface Look {
  table: Table;
  matches: Match[];
  /** a field a column names outright */
  by: (key: string) => boolean;
  /** the lines above the headings, as one text */
  above: string;
}
const under = (t: Table, h: string): 'dates' | 'figures' | 'codes' | 'words' => {
  if (dated(t, h)) return 'dates';
  const v = column(t, h).map((x) => x.v.trim()).filter(Boolean);
  if (v.length && v.filter((x) => /^[\d.,\s]+\s*(?:kgs?|kilos?|mt|t|tonnes?)?\.?$/i.test(x)).length >= v.length * 0.7) return 'figures';
  return v.length && v.every((x) => /\d/.test(x) && !/\s\w+\s/.test(x)) ? 'codes' : 'words';
};
type Shape = [key: string, heading: RegExp, under: ReturnType<typeof under>];
const ENDS: Shape[] = [
  ['origin', /^(?:load(?:s|ed|ing)?|pick(?:ed|s)?[- ]?up|port out|out of|start(?:s|ing)?|collect(?:s|ed|ion)?|leaves?|departs?)\b(?:\s+(?:at|in|from|port|point|place|town|city))?$/i, 'words'],
  ['destination', /^(?:unload(?:s|ed|ing)?|drop(?:s|ped)?(?:[- ]?off)?|port in|into|deliver(?:s|ed|y)?|discharg(?:e|es|ed|ing)|ends?|arrives?|coming|comes|going|goes|bound|lands?)\b(?:\s+(?:at|in|to|for|port|point|place|town|city))?$/i, 'words'],
  ['carrier', /^(?:the )?(?:haulier|carrier|transporter|shipping line|airline|trucker|operator)\b/i, 'words'],
];
const SHAPES: Partial<Record<TableKind, Shape[]>> = {
  rates: [...ENDS, ['validTo', /^(?:last|until|till|up ?to|ends?|expir\w*|(?:good|valid|holds?) (?:till|until|to|up ?to))\b|\b(?:until|till|up ?to|to)$/i, 'dates'], ['validFrom', /^(?:first|from|starts?|since|effective|applies|as (?:of|from)|(?:good|valid|holds?)(?: from)?)\b|\bfrom$/i, 'dates']],
  shipments: [
    ...ENDS,
    ['depart', /^(?:planned |expected )?(?:sail(?:s|ing)?|depart(?:s|ure)?|leav(?:es|ing)|load(?:s|ing)?|dispatch|despatch|collect(?:s|ion)?|pick[- ]?up|fl(?:y|ies|ight)|start(?:s)?|goes out|rolls)\b(?:\s+(?:on|day|date|planned|plan))?$/i, 'dates'],
    ['arrive', /^(?:planned |expected )?(?:arriv(?:es|al)|due|lands?|landing|reach(?:es)?|deliver(?:s|y)?|unload(?:s|ing)?|berth(?:s|ing)?|there)\b(?:\s+(?:in|on|by|at|day|date|planned|plan))?$/i, 'dates'],
    ['ref', /^(?:our |desk )?(?:journey|trip|booking|shipment|consignment|load|job|run|docket|movement|move|transport|voyage)\b(?:\s*(?:no|number|id|ref\w*|code)\.?)?$/i, 'codes'],
  ],
  orders: [
    ['po', /^(?:our |your |client'?s? |customer'?s? |sales |purchase |export |dispatch )?(?:orders?|po|p\.o\.|indent|requisition)\b(?:\s*(?:no|number|id|ref\w*|code)\.?)?$/i, 'codes'],
    ['weight', /^(?!.*\b(?:net|tare|each|per|limit|max\w*)\b).*\b(?:weight|wt|gross|kgs?|kilos?|tonnes?|mt)\b/i, 'figures'],
    ['destination', /^(?:going to|goes to|for|ship(?:s|ped)? to|deliver(?:s|ed|y)? (?:to|at)|depot|store|buyer'?s store|bound for)$/i, 'words'],
  ],
  sites: [['name', /^(?:called|names?(?: of (?:place|site|store))?|places?|sites?|stores?|depots?|units?|buildings?)$/i, 'words']],
};
const looked = new WeakMap<string[][], Map<string, Look>>();
/** A sheet read as one kind. The same sheet is asked about many times over, so the answer is kept with its rows. */
export function look(rows: string[][], kind: TableKind, said?: SheetMapping): Look {
  const had = looked.get(rows) ?? new Map<string, Look>();
  looked.set(rows, had);
  const key = `${kind}|${said ? JSON.stringify(said) : ''}`;
  const l = had.get(key) ?? lookAt(rows, kind, said);
  had.set(key, l);
  return l;
}
function lookAt(rows: string[][], kind: TableKind, said?: SheetMapping): Look {
  const { fields, spec } = TABLE[kind];
  const table = findTable(rows, fields);
  const heads = table.headers.filter(Boolean);
  const known: SheetMapping = { ...said };
  if (kind === 'rates') {
    const h = heads.filter((x) => RATE_HEAD.test(x.replace(/[()/_-]+/g, ' ').trim()) && !/\b(?:type|basis|unit|class)\b/i.test(x));
    if (h.length === 1) known.rate = h[0];
    // "From" and "To" over dates are the period, and the ports then stand in columns of their own
    for (const [key, name] of [['validFrom', 'from'], ['validTo', 'to']] as const) {
      const c = heads.find((x) => x.trim().toLowerCase() === name);
      if (c && dated(table, c)) known[key] = c;
    }
    // over towns they are the two ends of the trip, whether or not the sheet has a period
    for (const [key, name] of [['origin', 'from'], ['destination', 'to']] as const) {
      const c = heads.find((x) => x.trim().toLowerCase() === name);
      if (c && !known[key] && under(table, c) === 'words') known[key] = c;
    }
  }
  // "Ex" and "Upto" over towns are the two ends of a trip, whatever "upto" means on another sheet
  for (const name of ['upto', 'up to']) {
    const c = heads.find((x) => x.trim().toLowerCase() === name);
    if (c && !dated(table, c) && (kind === 'rates' || kind === 'shipments')) known.destination = c;
  }
  if (kind === 'orders') {
    // a sheet with a net and a gross weight: the gross weight is what moves
    const g = heads.filter((x) => /\bgross\b/i.test(x) && /\b(?:wt|weight|kgs?|mt|mass|t)\b/i.test(x) && !EACH.test(x));
    if (g.length === 1) known.weight = g[0];
    // "Quantity 18.4, UoM MT": the quantity is the weight
    const unit = heads.find((x) => /^(?:uom|unit|units? of measure)$/i.test(x.trim()));
    const qty = heads.find((x) => /^(?:qty|quantity)$/i.test(x.trim()));
    if (!g.length && unit && qty && !heads.some((x) => /\b(?:weight|wt)\b/i.test(x)) && column(table, unit).some((x) => unitIn(x.v))) known.weight = qty;
  }
  const matches = suggestMatches(table, fields, spec, known).map((m) => (kind === 'orders' && m.field.key === 'weight' && EACH.test(m.column) ? { ...m, column: '', how: 'none' as const, doubt: undefined } : m)).map((m) => (m.how === 'similar' && QUIET.has(m.field.key) ? { ...m, column: '', how: 'none' as const, doubt: undefined } : m));
  const mode = matches.find((m) => m.field.key === 'mode');
  const byMode = mode && !mode.column ? heads.find((h) => { const v = column(table, h).map((x) => x.v.trim()); return v.length > 1 && v.every((x) => /^(?:by )?(?:road|air|sea|ocean|ship|truck|surface|flight|water)$/i.test(x)); }) : undefined;
  if (byMode) Object.assign(mode!, { column: byMode, how: 'name', doubt: undefined, sample: column(table, byMode)[0]?.v ?? '' });
  // a heading nobody listed, read by its first word and by what stands under it: "Unloads at" over towns, "Sails" over dates
  const taken = () => matches.flatMap((m) => (m.column && m.how !== 'similar' ? [m.column] : []));
  for (const [key, re, what] of SHAPES[kind] ?? []) {
    const m = matches.find((x) => x.field.key === key);
    if (!m || (m.column && m.how !== 'similar') || said?.[key]) continue;
    const fit = heads.filter((h) => !taken().includes(h) && re.test(h.trim()) && under(table, h) === what);
    if (fit.length === 1) Object.assign(m, { column: fit[0], how: 'name', doubt: undefined, sample: column(table, fit[0])[0]?.v ?? '' });
  }
  // "Load" over "21,6 t" and "6.200 kg": the cells say that it is the weight
  const wt = kind === 'orders' ? matches.find((x) => x.field.key === 'weight') : undefined;
  if (wt && !wt.column && !said?.weight) {
    const fit = heads.filter((h) => !taken().includes(h) && !EACH.test(h) && !/\b(?:net|tare|max\w*|limit)\b/i.test(h) && (() => { const v = column(table, h).map((x) => x.v.trim()); return v.length > 1 && v.every((x) => /^[\d.,\s]+\s*(?:kgs?|kilos?|mt|t|tonnes?)?\.?$/i.test(x)) && v.filter((x) => /[a-z]/i.test(x)).length >= v.length * 0.7; })());
    if (fit.length === 1) Object.assign(wt, { column: fit[0], how: 'name', doubt: undefined, sample: column(table, fit[0])[0]?.v ?? '' });
  }
  return { table, matches, by: (key) => matches.some((m) => m.field.key === key && m.column && m.how !== 'similar'), above: rows.slice(0, table.headerRow - 1).map((r) => r.filter((c) => c.trim()).join(' ')).filter(Boolean).join(' · ') };
}
/** "Rs per trip" and "USD per box" in one column: the currency and what the rate is charged per, as two columns. */
export function splitMoney(rows: string[][]): string[][] {
  const table = look(rows, 'rates').table;
  const at = table.headerRow - 1;
  const ONE = /^\s*((?:inr|rs\.?|rupees|₹|usd|us\$|\$|eur|euros?|€|[A-Z]{3}))(?:\s*\/\s*|\s+(?:per|a)\s+)([A-Za-z]+)\.?\s*$/i;
  const j = table.headers.findIndex((h) => { const v = h ? column(table, h).map((x) => x.v) : []; return v.length > 0 && v.every((c) => ONE.test(c)) && v.length * 2 > table.rows.filter((r, i) => i > at && r.length).length; });
  if (j < 0) return rows;
  return rows.map((r, i) => { if (i < at || !r.some((c) => c.trim())) return r; const m = i === at ? ['', 'Currency', 'Per'] : (ONE.exec(r[j] ?? '') ?? ['', '', '']); return [...r.slice(0, j), i > at && m[1] ? (ccysIn(`${m[1]} `)[0] ?? (/\$/.test(m[1]) ? 'USD' : m[1].toUpperCase())) : m[1], m[2], ...r.slice(j + 1)]; });
}
/** A sheet with a column of rates for each container size, as one row per size. Row numbers are kept in `from`. */
export function unpivot(rows: string[][]): { rows: string[][]; from: number[] } | null {
  const l = look(rows, 'rates');
  const sizes = l.table.headers.map((h, j) => ({ j, size: h ? sizeIn(h) : undefined })).filter((x) => x.size);
  if (!sizes.length || !['carrier', 'origin', 'destination'].every(l.by) || l.by('rate')) return null;
  const at = l.table.headerRow - 1;
  const keep = l.table.headers.map((_, j) => j).filter((j) => !sizes.some((s) => s.j === j));
  const out: string[][] = [];
  const from: number[] = [];
  l.table.rows.forEach((r, i) => {
    if (i < at) return void (out.push(rows[i]), from.push(i + 1));
    if (i === at) return void (out.push([...keep.map((j) => l.table.headers[j]), 'Equipment', 'Rate']), from.push(i + 1));
    if (!r.length) return;
    for (const s of sizes) if (r[s.j]?.trim()) out.push([...keep.map((j) => r[j] ?? ''), s.size!, r[s.j]]), from.push(i + 1);
  });
  return { rows: out, from };
}
/** What a sheet holds, from its column names; null when nothing fits. */
export function sheetIs(rows: string[][]): { kind: TableKind; why: string } | null {
  const said = (l: Look, ...keys: string[]) => `it has the columns ${keys.map((k) => l.matches.find((m) => m.field.key === k)?.column).filter(Boolean).slice(0, 4).map((c) => `“${c}”`).join(', ')}`;
  const inv = look(rows, 'invoices');
  if (inv.by('invoice') && inv.by('amount') && inv.by('carrier')) return { kind: 'invoices', why: said(inv, 'invoice', 'carrier', 'amount') };
  const rates = look(rows, 'rates');
  if (['carrier', 'origin', 'destination'].every(rates.by) && (rates.by('rate') || unpivot(rows))) return { kind: 'rates', why: said(rates, 'carrier', 'origin', 'destination', 'rate') };
  const orders = look(rows, 'orders');
  const ships = look(rows, 'shipments');
  const moves = ships.by('carrier') && ships.by('origin') && ships.by('destination');
  if (orders.by('po') && !moves && !rates.by('rate') && (orders.by('weight') || ((orders.by('qty') || orders.by('volume')) && (orders.by('ready') || orders.by('required') || orders.by('destination'))))) return { kind: 'orders', why: said(orders, 'po', 'ready', 'required', 'weight') };
  const priced = moneyCols(ships.table);
  if (rates.by('carrier') && rates.by('origin') && rates.by('destination') && priced.length && !ships.by('ref')) return { kind: 'rates', why: said(rates, 'carrier', 'origin', 'destination') };
  // a sheet with no number for a shipment and a column of plain figures in the hundreds or more may be prices under a word nobody knows
  const maybePriced = !ships.by('ref') && !['planned', 'depart', 'arrive', 'departed', 'delivered', 'arrived'].some(ships.by) && !spare(ships.table, [], 'codes').some((h) => column(ships.table, h).some((x) => /[A-Za-z]/.test(x.v)));
  if (!priced.length && !maybePriced && ships.by('origin') && ships.by('destination') && (['planned', 'depart', 'arrive', 'departed', 'delivered', 'arrived'].some(ships.by) || spare(ships.table, [], 'dates').length)) return { kind: 'shipments', why: said(ships, 'ref', 'carrier', 'origin', 'destination') };
  const sites = look(rows, 'sites');
  const carriers = look(rows, 'carriers');
  // a carrier list names each carrier once; a sheet where they come back is a list of something they move
  const twice = (() => { const c = carriers.matches.find((m) => m.field.key === 'name')?.column; const v = c ? column(carriers.table, c).map((x) => x.v.toLowerCase()) : []; return new Set(v).size < v.length; })();
  if (carriers.by('name') && carriers.by('kind') && !sites.by('city') && !sites.by('lat') && !twice && spare(carriers.table, [], 'dates').length < 2) return { kind: 'carriers', why: said(carriers, 'name', 'kind', 'code') };
  if (sites.by('name') && (sites.by('city') || sites.by('country') || sites.by('lat') || sites.by('address'))) return { kind: 'sites', why: said(sites, 'name', 'city', 'country') };
  return null;
}
/** The mode a truck size or a price per trip gives away. A sea container moves by road too, so its size says nothing. */
export const truckIn = (equipment: string, per?: string) => per === 'trip' || /\b(?:trailer|wheeler|truck|lorry|sxl|mxl|tata|eicher|curtain|tautliner|van|\d{2}\s?(?:ft|feet|')(?:\s?(?:closed|open|container body))?)\b/i.test(equipment.replace(/^(20|40|45)\s?(?:ft|')?\s?(?:gp|dv|dc|hc|hq|rf|std)?$/i, ''));
let countries: Map<string, string> | null = null;
/** A country as its two-letter code, from the code or its English name; '' when it is neither. */
export function countryOf(raw: string): string {
  const t = raw.trim();
  if (/^[A-Za-z]{2}$/.test(t)) return t.toUpperCase();
  if (!countries) {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    countries = new Map([['uk', 'GB'], ['usa', 'US'], ['uae', 'AE'], ['holland', 'NL'], ['korea', 'KR'], ['turkey', 'TR']]);
    for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
      const c = String.fromCharCode(a, b);
      const n = dn.of(c);
      if (n && n !== c) countries.set(n.toLowerCase(), c);
    }
  }
  return countries.get(t.toLowerCase()) ?? '';
}
