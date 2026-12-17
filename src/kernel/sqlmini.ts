// A small, read-only SQL engine for the analyst workbench (#209). It reads flat tables of plain objects and can
// change nothing: there is no statement but SELECT, no join, no eval and no access to anything but the tables
// it is given. Sizes measured on #209: a full engine (alasql, sql.js) would add 0.5 to 0.9 MB to the single-file
// artifact; this one is a few kilobytes.
//
//   SELECT [DISTINCT] expr [AS name], … | *
//   FROM table
//   [WHERE expr] [GROUP BY expr, …] [HAVING expr] [ORDER BY expr [ASC|DESC], …] [LIMIT n [OFFSET m]]
//
//   expressions  numbers, 'text', NULL, TRUE, FALSE, columns, + - * / %, ||, = != <> < <= > >=, AND OR NOT,
//                IN (…), BETWEEN … AND …, LIKE (% and _), IS [NOT] NULL, CASE WHEN … THEN … ELSE … END
//   aggregates   COUNT(*), COUNT([DISTINCT] x), SUM, AVG, MIN, MAX, MEDIAN
//   functions    ROUND(x[, n]), ABS, LOWER, UPPER, LENGTH, COALESCE, DATE(t), MONTH(t), WEEK(t) (the Monday),
//                HOURS(ms), DAYS(ms); times are milliseconds since 1970, as stored
//   nulls        a comparison or sum with NULL is NULL, and WHERE keeps only rows that are true
export class SqlError extends Error {}
export type Value = number | string | boolean | null;
export type Table = Record<string, Value>[];
export interface Result {
  columns: string[];
  rows: Value[][];
  truncated: boolean;
}
export const MAX_ROWS = 5000;

// ---------- tokens ----------
type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'kw' | 'end'; v: string; at: number };
const KW = new Set('select distinct from where group by having order asc desc limit offset as and or not in between like is null true false case when then else end'.split(' '));
function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '-' && src[i + 1] === '-') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    const at = i;
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      if (/[eE]/.test(src[j] ?? '') && /[-+0-9]/.test(src[j + 1] ?? '')) {
        j += 2;
        while (j < src.length && /[0-9]/.test(src[j])) j++;
      }
      out.push({ t: 'num', v: src.slice(i, j), at });
      i = j;
    } else if (c === "'") {
      let s = '';
      i++;
      for (;;) {
        if (i >= src.length) throw new SqlError(`Text started at character ${at + 1} is not closed with '`);
        if (src[i] === "'" && src[i + 1] === "'") (s += "'"), (i += 2);
        else if (src[i] === "'") {
          i++;
          break;
        } else s += src[i++];
      }
      out.push({ t: 'str', v: s, at });
    } else if (c === '"') {
      const j = src.indexOf('"', i + 1);
      if (j < 0) throw new SqlError(`Name started at character ${at + 1} is not closed with "`);
      out.push({ t: 'id', v: src.slice(i + 1, j).toLowerCase(), at });
      i = j + 1;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const w = src.slice(i, j).toLowerCase();
      out.push({ t: KW.has(w) ? 'kw' : 'id', v: w, at });
      i = j;
    } else {
      const two = src.slice(i, i + 2);
      if (['<=', '>=', '<>', '!=', '||'].includes(two)) (out.push({ t: 'op', v: two, at }), (i += 2));
      else if ('=<>+-*/%(),;.'.includes(c)) (out.push({ t: 'op', v: c, at }), i++);
      else throw new SqlError(`Unexpected “${c}” at character ${at + 1}`);
    }
  }
  while (out.length && out[out.length - 1].v === ';' && out[out.length - 1].t === 'op') out.pop();
  out.push({ t: 'end', v: '', at: src.length });
  return out;
}

// ---------- syntax ----------
export type Expr =
  | { k: 'lit'; v: Value }
  | { k: 'col'; name: string }
  | { k: 'star' }
  | { k: 'un'; op: '-' | 'not'; e: Expr }
  | { k: 'bin'; op: string; a: Expr; b: Expr }
  | { k: 'fn'; name: string; args: Expr[]; distinct?: boolean }
  | { k: 'in'; e: Expr; list: Expr[]; not: boolean }
  | { k: 'between'; e: Expr; lo: Expr; hi: Expr; not: boolean }
  | { k: 'like'; e: Expr; pat: Expr; not: boolean }
  | { k: 'isnull'; e: Expr; not: boolean }
  | { k: 'case'; whens: { w: Expr; t: Expr }[]; els: Expr | null };
export interface Query {
  distinct: boolean;
  select: { e: Expr; name: string }[] | '*';
  from: string;
  where: Expr | null;
  groupBy: Expr[];
  having: Expr | null;
  orderBy: { e: Expr; desc: boolean }[];
  limit: number | null;
  offset: number;
}
export const AGGS = new Set(['count', 'sum', 'avg', 'min', 'max', 'median']);
const FNS = new Set(['round', 'abs', 'lower', 'upper', 'length', 'coalesce', 'date', 'month', 'week', 'hours', 'days']);

export function parse(src: string): Query {
  const ts = lex(src);
  let p = 0;
  const peek = () => ts[p];
  const is = (v: string) => (peek().t === 'kw' || peek().t === 'op') && peek().v === v;
  const take = (v: string) => (is(v) ? (p++, true) : false);
  const need = (v: string) => {
    if (!take(v)) throw new SqlError(`Expected ${v.toUpperCase()} at character ${peek().at + 1}${peek().v ? `, found “${peek().v}”` : ''}`);
  };
  if (!is('select')) throw new SqlError('Only SELECT queries can be run here: the workbench reads, it never changes anything.');
  const expr = (): Expr => or();
  const or = (): Expr => {
    let a = and();
    while (take('or')) a = { k: 'bin', op: 'or', a, b: and() };
    return a;
  };
  const and = (): Expr => {
    let a = not();
    while (take('and')) a = { k: 'bin', op: 'and', a, b: not() };
    return a;
  };
  const not = (): Expr => (take('not') ? { k: 'un', op: 'not', e: not() } : cmp());
  const cmp = (): Expr => {
    const a = concat();
    if (peek().t === 'op' && ['=', '!=', '<>', '<', '<=', '>', '>='].includes(peek().v)) {
      const op = ts[p++].v;
      return { k: 'bin', op: op === '<>' ? '!=' : op, a, b: concat() };
    }
    if (take('is')) {
      const n = take('not');
      need('null');
      return { k: 'isnull', e: a, not: n };
    }
    const n = take('not');
    if (take('in')) {
      need('(');
      const list = [expr()];
      while (take(',')) list.push(expr());
      need(')');
      return { k: 'in', e: a, list, not: n };
    }
    if (take('between')) {
      const lo = concat();
      need('and');
      return { k: 'between', e: a, lo, hi: concat(), not: n };
    }
    if (take('like')) return { k: 'like', e: a, pat: concat(), not: n };
    if (n) throw new SqlError(`Expected IN, BETWEEN or LIKE after NOT at character ${peek().at + 1}`);
    return a;
  };
  const concat = (): Expr => {
    let a = add();
    while (take('||')) a = { k: 'bin', op: '||', a, b: add() };
    return a;
  };
  const add = (): Expr => {
    let a = mul();
    while (is('+') || is('-')) a = { k: 'bin', op: ts[p++].v, a, b: mul() };
    return a;
  };
  const mul = (): Expr => {
    let a = unary();
    while (is('*') || is('/') || is('%')) a = { k: 'bin', op: ts[p++].v, a, b: unary() };
    return a;
  };
  const unary = (): Expr => (take('-') ? { k: 'un', op: '-', e: unary() } : (take('+'), atom()));
  const atom = (): Expr => {
    const t = peek();
    if (t.t === 'num') return p++, { k: 'lit', v: Number(t.v) };
    if (t.t === 'str') return p++, { k: 'lit', v: t.v };
    if (take('null')) return { k: 'lit', v: null };
    if (take('true')) return { k: 'lit', v: true };
    if (take('false')) return { k: 'lit', v: false };
    if (take('(')) {
      if (is('select')) throw new SqlError('Queries inside queries are not supported here.');
      const e = expr();
      need(')');
      return e;
    }
    if (take('case')) {
      const whens: { w: Expr; t: Expr }[] = [];
      while (take('when')) {
        const w = expr();
        need('then');
        whens.push({ w, t: expr() });
      }
      if (!whens.length) throw new SqlError(`CASE needs at least one WHEN, at character ${t.at + 1}`);
      const els = take('else') ? expr() : null;
      need('end');
      return { k: 'case', whens, els };
    }
    if (t.t === 'id') {
      p++;
      if (take('(')) {
        const name = t.v;
        if (!AGGS.has(name) && !FNS.has(name)) throw new SqlError(`There is no function ${name.toUpperCase()}. Functions: ${[...AGGS, ...FNS].map((x) => x.toUpperCase()).join(', ')}`);
        if (name === 'count' && take('*')) return need(')'), { k: 'fn', name, args: [{ k: 'star' }] };
        const distinct = take('distinct');
        const args: Expr[] = [];
        if (!is(')')) {
          args.push(expr());
          while (take(',')) args.push(expr());
        }
        need(')');
        return { k: 'fn', name, args, distinct };
      }
      if (is('.')) throw new SqlError('Joins are not supported: each table already carries what it needs.');
      return { k: 'col', name: t.v };
    }
    throw new SqlError(t.t === 'end' ? 'The query ends too early' : `Unexpected “${t.v}” at character ${t.at + 1}`);
  };
  need('select');
  const distinct = take('distinct');
  let select: Query['select'];
  if (take('*')) select = '*';
  else {
    select = [];
    do {
      const at = peek().at;
      const e = expr();
      let name = take('as') ? (peek().t === 'id' || peek().t === 'str' ? ts[p++].v : (() => { throw new SqlError(`Expected a name after AS at character ${peek().at + 1}`); })()) : peek().t === 'id' ? ts[p++].v : '';
      if (!name) name = e.k === 'col' ? e.name : src.slice(at, peek().at).trim().toLowerCase().replace(/\s+/g, ' ');
      select.push({ e, name });
    } while (take(','));
  }
  need('from');
  if (peek().t !== 'id') throw new SqlError(`Expected a table name after FROM at character ${peek().at + 1}`);
  const from = ts[p++].v;
  if (take(',') || (peek().t === 'id' && peek().v === 'join')) throw new SqlError('Joins are not supported: each table already carries what it needs.');
  const where = take('where') ? expr() : null;
  const groupBy: Expr[] = [];
  if (take('group')) {
    need('by');
    do groupBy.push(expr());
    while (take(','));
  }
  const having = take('having') ? expr() : null;
  const orderBy: Query['orderBy'] = [];
  if (take('order')) {
    need('by');
    do {
      const e = expr();
      const desc = take('desc') ? true : (take('asc'), false);
      orderBy.push({ e, desc });
    } while (take(','));
  }
  let limit: number | null = null,
    offset = 0;
  if (take('limit')) {
    const t = peek();
    if (t.t !== 'num') throw new SqlError(`Expected a number after LIMIT at character ${t.at + 1}`);
    p++;
    limit = Math.max(0, Math.floor(Number(t.v)));
    if (take('offset')) {
      const o = peek();
      if (o.t !== 'num') throw new SqlError(`Expected a number after OFFSET at character ${o.at + 1}`);
      p++;
      offset = Math.max(0, Math.floor(Number(o.v)));
    }
  }
  if (peek().t !== 'end') throw new SqlError(`Unexpected “${peek().v}” at character ${peek().at + 1}${peek().t === 'op' && peek().v === ';' ? ': run one query at a time' : ''}`);
  return { distinct, select, from, where, groupBy, having, orderBy, limit, offset };
}

// ---------- running ----------
const hasAgg = (e: Expr): boolean => {
  switch (e.k) {
    case 'fn':
      return AGGS.has(e.name) || e.args.some(hasAgg);
    case 'un':
      return hasAgg(e.e);
    case 'bin':
      return hasAgg(e.a) || hasAgg(e.b);
    case 'in':
      return hasAgg(e.e) || e.list.some(hasAgg);
    case 'between':
      return hasAgg(e.e) || hasAgg(e.lo) || hasAgg(e.hi);
    case 'like':
      return hasAgg(e.e) || hasAgg(e.pat);
    case 'isnull':
      return hasAgg(e.e);
    case 'case':
      return e.whens.some((w) => hasAgg(w.w) || hasAgg(w.t)) || (!!e.els && hasAgg(e.els));
    default:
      return false;
  }
};
const key = (e: Expr) => JSON.stringify(e);
const num = (v: Value): number | null => (v == null ? null : typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : Number.isFinite(Number(v)) && v !== '' ? Number(v) : null);
const truthy = (v: Value) => v === true || (typeof v === 'number' && v !== 0);
const cmpv = (a: Value, b: Value): number => (typeof a === 'number' && typeof b === 'number' ? a - b : typeof a === 'boolean' || typeof b === 'boolean' ? Number(a) - Number(b) : String(a).localeCompare(String(b)));
const iso = (t: Value) => (num(t) == null ? null : new Date(num(t)!).toISOString());
const likeRe = (pat: string) => new RegExp('^' + pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'is');

interface Ctx {
  row?: Record<string, Value>;
  group?: Record<string, Value>[];
  groupKeys?: Set<string>;
  aliases?: Map<string, Expr>;
}
function ev(e: Expr, c: Ctx, cols: Set<string>): Value {
  // in a group, an expression that is itself a GROUP BY key takes its value from the group's rows
  if (c.group && e.k !== 'lit' && c.groupKeys!.has(key(e))) return c.group.length ? ev(e, { row: c.group[0], aliases: c.aliases }, cols) : null;
  switch (e.k) {
    case 'lit':
      return e.v;
    case 'star':
      throw new SqlError('* can only be used as SELECT * or COUNT(*)');
    case 'col': {
      if (!cols.has(e.name)) {
        const a = c.aliases?.get(e.name);
        if (a) return ev(a, c, cols);
        throw new SqlError(`There is no column ${e.name}`);
      }
      if (c.group) {
        if (!c.groupKeys!.has(key(e))) throw new SqlError(`${e.name} must be in GROUP BY or inside an aggregate such as COUNT or SUM`);
        return c.group[0]?.[e.name] ?? null;
      }
      return c.row![e.name] ?? null;
    }
    case 'un': {
      const v = ev(e.e, c, cols);
      if (e.op === 'not') return v == null ? null : !truthy(v);
      const n = num(v);
      return n == null ? null : -n;
    }
    case 'bin': {
      if (e.op === 'and') {
        const a = ev(e.a, c, cols);
        if (a != null && !truthy(a)) return false;
        const b = ev(e.b, c, cols);
        if (b != null && !truthy(b)) return false;
        return a == null || b == null ? null : true;
      }
      if (e.op === 'or') {
        const a = ev(e.a, c, cols);
        if (a != null && truthy(a)) return true;
        const b = ev(e.b, c, cols);
        if (b != null && truthy(b)) return true;
        return a == null || b == null ? null : false;
      }
      const a = ev(e.a, c, cols),
        b = ev(e.b, c, cols);
      if (a == null || b == null) return null;
      if (e.op === '||') return String(a) + String(b);
      if (['=', '!=', '<', '<=', '>', '>='].includes(e.op)) {
        const d = cmpv(a, b);
        return e.op === '=' ? d === 0 : e.op === '!=' ? d !== 0 : e.op === '<' ? d < 0 : e.op === '<=' ? d <= 0 : e.op === '>' ? d > 0 : d >= 0;
      }
      const x = num(a),
        y = num(b);
      if (x == null || y == null) throw new SqlError(`${e.op} needs numbers`);
      if ((e.op === '/' || e.op === '%') && y === 0) return null;
      return e.op === '+' ? x + y : e.op === '-' ? x - y : e.op === '*' ? x * y : e.op === '/' ? x / y : x % y;
    }
    case 'in': {
      const v = ev(e.e, c, cols);
      if (v == null) return null;
      const hit = e.list.some((x) => {
        const w = ev(x, c, cols);
        return w != null && cmpv(v, w) === 0;
      });
      return e.not ? !hit : hit;
    }
    case 'between': {
      const v = ev(e.e, c, cols),
        lo = ev(e.lo, c, cols),
        hi = ev(e.hi, c, cols);
      if (v == null || lo == null || hi == null) return null;
      const r = cmpv(v, lo) >= 0 && cmpv(v, hi) <= 0;
      return e.not ? !r : r;
    }
    case 'like': {
      const v = ev(e.e, c, cols),
        pat = ev(e.pat, c, cols);
      if (v == null || pat == null) return null;
      const r = likeRe(String(pat)).test(String(v));
      return e.not ? !r : r;
    }
    case 'isnull': {
      const v = ev(e.e, c, cols);
      return e.not ? v != null : v == null;
    }
    case 'case': {
      for (const w of e.whens) if (truthy(ev(w.w, c, cols))) return ev(w.t, c, cols);
      return e.els ? ev(e.els, c, cols) : null;
    }
    case 'fn': {
      if (AGGS.has(e.name)) {
        if (!c.group) throw new SqlError(`${e.name.toUpperCase()} can be used in SELECT, HAVING or ORDER BY, not in WHERE`);
        if (e.name === 'count' && e.args[0]?.k === 'star') return c.group.length;
        if (e.args.length !== 1) throw new SqlError(`${e.name.toUpperCase()} takes one value`);
        let vs = c.group.map((row) => ev(e.args[0], { row, aliases: c.aliases }, cols)).filter((v): v is Exclude<Value, null> => v != null);
        if (e.distinct) vs = [...new Map(vs.map((v) => [`${typeof v}:${v}`, v])).values()];
        if (e.name === 'count') return vs.length;
        if (e.name === 'min' || e.name === 'max') return vs.length ? vs.reduce((m, v) => ((e.name === 'min' ? cmpv(v, m) < 0 : cmpv(v, m) > 0) ? v : m)) : null;
        const ns = vs.map(num).filter((v): v is number => v != null);
        if (!ns.length) return null;
        if (e.name === 'sum') return ns.reduce((a, b) => a + b, 0);
        if (e.name === 'avg') return ns.reduce((a, b) => a + b, 0) / ns.length;
        const s = ns.sort((a, b) => a - b);
        return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      }
      const a = e.args.map((x) => ev(x, c, cols));
      const one = () => {
        if (a.length !== 1) throw new SqlError(`${e.name.toUpperCase()} takes one value`);
        return a[0];
      };
      switch (e.name) {
        case 'coalesce':
          return a.find((v) => v != null) ?? null;
        case 'round': {
          const n = num(a[0]);
          const d = Math.max(0, Math.min(10, num(a[1] ?? 0) ?? 0));
          return n == null ? null : Math.round(n * 10 ** d) / 10 ** d;
        }
        case 'abs': {
          const n = num(one());
          return n == null ? null : Math.abs(n);
        }
        case 'lower':
        case 'upper': {
          const v = one();
          return v == null ? null : e.name === 'lower' ? String(v).toLowerCase() : String(v).toUpperCase();
        }
        case 'length': {
          const v = one();
          return v == null ? null : String(v).length;
        }
        case 'date':
          return iso(one())?.slice(0, 10) ?? null;
        case 'month':
          return iso(one())?.slice(0, 7) ?? null;
        case 'week': {
          const n = num(one());
          if (n == null) return null;
          const d = new Date(n);
          d.setUTCHours(0, 0, 0, 0);
          d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
          return d.toISOString().slice(0, 10);
        }
        case 'hours':
        case 'days': {
          const n = num(one());
          return n == null ? null : n / (e.name === 'hours' ? 36e5 : 864e5);
        }
      }
      throw new SqlError(`There is no function ${e.name.toUpperCase()}`);
    }
  }
}

/** Run a query over the given tables. Throws SqlError with a plain message when the query cannot run. */
export function run(src: string, tables: Record<string, { rows: Table; columns: string[] }>, maxRows = MAX_ROWS): Result {
  const q = parse(src);
  const t = tables[q.from];
  if (!t) throw new SqlError(`There is no table ${q.from}. Tables: ${Object.keys(tables).join(', ')}`);
  const cols = new Set(t.columns);
  let rows = t.rows;
  if (q.where) {
    if (hasAgg(q.where)) throw new SqlError('Aggregates such as COUNT or SUM cannot be used in WHERE; use HAVING');
    rows = rows.filter((row) => truthy(ev(q.where!, { row }, cols)));
  }
  const select = q.select === '*' ? t.columns.map((name) => ({ e: { k: 'col', name } as Expr, name })) : q.select;
  const aliases = new Map(select.filter((s) => !(s.e.k === 'col' && s.e.name === s.name)).map((s) => [s.name, s.e]));
  const grouped = q.groupBy.length > 0 || select.some((s) => hasAgg(s.e)) || (!!q.having && hasAgg(q.having));
  if (q.having && !grouped) throw new SqlError('HAVING needs GROUP BY or an aggregate');
  // each output row with the context needed to evaluate ORDER BY against it
  let out: { vals: Value[]; ctx: Ctx }[];
  if (grouped) {
    const gk = q.groupBy.map((g) => (g.k === 'col' && !cols.has(g.name) && aliases.has(g.name) ? aliases.get(g.name)! : g));
    const groupKeys = new Set(gk.map(key));
    const groups = new Map<string, Record<string, Value>[]>();
    for (const row of rows) {
      const k = JSON.stringify(gk.map((g) => ev(g, { row }, cols)));
      const list = groups.get(k);
      if (list) list.push(row);
      else groups.set(k, [row]);
    }
    if (!q.groupBy.length && !groups.size) groups.set('[]', []);
    out = [...groups.values()].map((group) => {
      const ctx: Ctx = { group, groupKeys, aliases };
      return { vals: select.map((s) => ev(s.e, ctx, cols)), ctx };
    });
    if (q.having) out = out.filter((o) => truthy(ev(q.having!, o.ctx, cols)));
  } else out = rows.map((row) => ({ vals: select.map((s) => ev(s.e, { row, aliases }, cols)), ctx: { row, aliases } }));
  if (q.distinct) {
    const seen = new Set<string>();
    out = out.filter((o) => {
      const k = JSON.stringify(o.vals);
      return seen.has(k) ? false : (seen.add(k), true);
    });
  }
  if (q.orderBy.length) {
    const keyFor = (o: { vals: Value[]; ctx: Ctx }, e: Expr): Value => {
      if (e.k === 'lit' && typeof e.v === 'number' && Number.isInteger(e.v)) {
        if (e.v < 1 || e.v > select.length) throw new SqlError(`ORDER BY ${e.v} is not a column of the result`);
        return o.vals[e.v - 1];
      }
      const i = e.k === 'col' ? select.findIndex((s) => s.name === e.name) : select.findIndex((s) => key(s.e) === key(e));
      return i >= 0 ? o.vals[i] : ev(e, o.ctx, cols);
    };
    const keyed = out.map((o) => ({ o, ks: q.orderBy.map((ob) => keyFor(o, ob.e)) }));
    keyed.sort((x, y) => {
      for (let i = 0; i < q.orderBy.length; i++) {
        const a = x.ks[i],
          b = y.ks[i];
        if (a === b) continue;
        const d = a == null ? 1 : b == null ? -1 : cmpv(a, b) * (q.orderBy[i].desc ? -1 : 1); // nulls last
        if (d) return d;
      }
      return 0;
    });
    out = keyed.map((x) => x.o);
  }
  const start = q.offset;
  const end = q.limit == null ? out.length : start + q.limit;
  const sliced = out.slice(start, end);
  return { columns: select.map((s) => s.name), rows: sliced.slice(0, maxRows).map((o) => o.vals), truncated: sliced.length > maxRows };
}
