// DuckDB for the workbench (#312), behind a seam: the workbench asks for an engine and gets DuckDB when it loads,
// or keeps the small built-in engine (sqlmini) when it cannot. Loaded only when someone chooses it.
//
// Safety: a new in-memory database is built for each set of tables. Our tables (already filtered for the person's
// role) and any CSV files they dropped in are loaded first; then file and network access are switched off for good
// (enable_external_access = false, extension downloads off, configuration locked), so a query can read only those
// tables. Queries must be one SELECT or WITH statement; the copy is in memory and nothing reaches the event log.
//
// The engine file is shipped gzipped (scripts/prepare-duckdb.mjs) and unpacked in the browser. It is named .gz.wasm
// because the artifact service serves .wasm files and not .gz ones; it is fetched and unpacked here, never streamed.
import type { Result, Table, Value } from './sqlmini';

export const DUCK_MAX_FILE = 50 * 1024 * 1024;
export interface DuckFile {
  /** the table name it is queried by */
  table: string;
  /** the file's name, as dropped */
  name: string;
  text: string;
}
export interface Duck {
  run(sql: string, maxRows: number): Promise<Result>;
  close(): Promise<void>;
  version: string;
}
type Tables = Record<string, { rows: Table; columns: string[] }>;

/** A file name as a table name: letters, digits and underscores, starting with a letter, prefixed file_. */
export function tableNameFor(file: string, taken: string[]): string {
  const base = 'file_' + (file.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'data');
  let n = base;
  for (let i = 2; taken.includes(n); i++) n = `${base}_${i}`;
  return n;
}

/** Our time functions, as in sqlmini (times are ms since 1970): DuckDB's own date, month and week take dates, so
 * calls to them are rewritten to these macros. Text inside quotes is left alone. */
const MACROS = [
  "create macro fpl_date(t) as strftime(epoch_ms(t::BIGINT), '%Y-%m-%d')",
  "create macro fpl_month(t) as strftime(epoch_ms(t::BIGINT), '%Y-%m')",
  "create macro fpl_week(t) as strftime(date_trunc('week', epoch_ms(t::BIGINT)), '%Y-%m-%d')",
  'create macro fpl_hours(t) as t / 3600000.0',
  'create macro fpl_days(t) as t / 86400000.0',
];
export function rewrite(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'" || ch === '"') {
      const j = sql.indexOf(ch, i + 1);
      const end = j < 0 ? sql.length : j + 1;
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    const m = /^(date|month|week|hours|days)(\s*\()/i.exec(sql.slice(i));
    const before = i === 0 ? '' : sql[i - 1];
    if (m && !/[\w.]/.test(before)) {
      out += `fpl_${m[1].toLowerCase()}${m[2]}`;
      i += m[0].length;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}
/** One SELECT or WITH statement, or a message saying why not. */
export function checkStatement(sql: string): string | null {
  const s = sql.trim().replace(/;\s*$/, '');
  if (!/^(select|with)\b/i.test(s)) return 'Only a SELECT (or WITH … SELECT) query can run here.';
  // a semicolon outside quotes means a second statement
  let q: string | null = null;
  for (const ch of s) {
    if (q) {
      if (ch === q) q = null;
    } else if (ch === "'" || ch === '"') q = ch;
    else if (ch === ';') return 'One query at a time.';
  }
  return null;
}

/** Our tables as CSV with explicit types, so a column of nulls or numbers loads as what it is. */
function csvOf(t: { rows: Table; columns: string[] }): { text: string; types: Record<string, string> } {
  const types: Record<string, string> = {};
  for (const c of t.columns) {
    const v = t.rows.find((r) => r[c] != null)?.[c];
    types[c] = typeof v === 'number' ? 'DOUBLE' : typeof v === 'boolean' ? 'BOOLEAN' : 'VARCHAR';
  }
  const cell = (v: Value) => (v == null ? '\\N' : typeof v === 'string' ? `"${v.replace(/"/g, '""')}"` : String(v));
  const text = [t.columns.map((c) => `"${c}"`).join(','), ...t.rows.map((r) => t.columns.map((c) => cell(r[c] ?? null)).join(','))].join('\n');
  return { text, types };
}
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

let wasmUrl: Promise<string> | null = null;
/** The engine, unpacked once per page. */
function engineUrl(): Promise<string> {
  wasmUrl ??= (async () => {
    const res = await fetch(new URL('../../vendor/duckdb/duckdb-eh.gz.wasm', import.meta.url));
    if (!res.ok || !res.body) throw new Error(`the DuckDB engine did not load (${res.status})`);
    const bytes = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }));
  })();
  wasmUrl.catch(() => (wasmUrl = null));
  return wasmUrl;
}

/** Arrow values to the workbench's plain values. */
function plain(v: unknown, type: { typeId?: number; scale?: number; toString(): string }): Value {
  if (v == null) return null;
  const t = String(type);
  if (/^Decimal/.test(t)) return Number(String(v).replace(/"/g, '')) / 10 ** (type.scale ?? 0);
  if (typeof v === 'bigint') return Number(v);
  if (/^Date/.test(t)) return new Date(Number(v)).toISOString().slice(0, 10);
  if (/^Timestamp/.test(t)) return typeof v === 'number' ? v : Number(v);
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (v instanceof Date) return v.toISOString();
  try {
    return JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? Number(x) : x));
  } catch {
    return String(v);
  }
}

/** Opens a DuckDB with these tables and files loaded, and file and network access then switched off. */
export async function openDuck(tables: Tables, files: DuckFile[] = []): Promise<Duck> {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const worker = new Worker(new URL('../../vendor/duckdb/duckdb-browser-eh.worker.js', import.meta.url));
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), worker);
  try {
    await db.instantiate(await engineUrl());
    const c = await db.connect();
    await c.query('set autoinstall_known_extensions = false');
    await c.query('set autoload_known_extensions = false');
    for (const [name, t] of Object.entries(tables)) {
      const { text, types } = csvOf(t);
      const file = `t_${name}.csv`;
      await db.registerFileText(file, text);
      const cols = Object.entries(types).map(([k, v]) => `${lit(k)}: ${lit(v)}`).join(', ');
      await c.query(`create table ${ident(name)} as select * from read_csv(${lit(file)}, header = true, nullstr = '\\N', quote = '"', escape = '"', columns = {${cols}})`);
      await db.dropFile(file);
    }
    for (const f of files) {
      const file = `f_${f.table}.csv`;
      await db.registerFileText(file, f.text);
      await c.query(`create table ${ident(f.table)} as select * from read_csv_auto(${lit(file)}, sample_size = -1)`);
      await db.dropFile(file);
    }
    for (const m of MACROS) await c.query(m);
    await c.query('set enable_external_access = false');
    await c.query('set lock_configuration = true');
    const version = await db.getVersion();
    return {
      version,
      async run(sql, maxRows) {
        const why = checkStatement(sql);
        if (why) throw new Error(why);
        const t = await c.query(rewrite(sql.trim().replace(/;\s*$/, '')));
        const fields = t.schema.fields;
        const n = Math.min(t.numRows, maxRows);
        const cols = fields.map((_, i) => t.getChildAt(i)!);
        const rows: Value[][] = [];
        for (let r = 0; r < n; r++) rows.push(fields.map((f, i) => plain(cols[i].get(r), f.type)));
        return { columns: fields.map((f) => f.name), rows, truncated: t.numRows > maxRows };
      },
      async close() {
        await c.close();
        await db.terminate();
      },
    };
  } catch (e) {
    await db.terminate().catch(() => undefined);
    throw e;
  }
}
