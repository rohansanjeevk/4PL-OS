// Weekly format mining (tests/program/mining.ts): a free model proposes the column headers real teams put on each
// kind of sheet the OS imports (src/kernel/sheets.ts SHEET_KINDS), and the OS's own header guess is scored against
// what each header was meant to be. Headers it misses, and headers it takes for the wrong column, are listed for a
// person to judge: a proposal is a lead, not a fact, and an ambiguous word ("Party", "Code") should stay unmapped.
// Pure functions only, so tests/logic/miningtest.ts can check them without a network.
import { SHEET_KINDS, guessMapping, normHeader, type SheetKind } from '../../src/kernel/sheets';
import { jsonFrom } from './openrouter';

export const KINDS = Object.keys(SHEET_KINDS) as SheetKind[];

/** Who might send the sheet: each round asks for headers in another voice, so the rounds do not repeat each other. */
export const STYLES = [
  'an Indian road transporter (truck owner or fleet operator) typing the sheet in Excel',
  'an export of an ERP system such as SAP, Oracle or Tally, with short system field names',
  'a client\'s supply chain planner, in plain words',
  'a freight forwarder or customs broker, with trade abbreviations',
  'a warehouse or plant dispatch team, with Hinglish or shortened words',
  'a procurement team comparing quotes, with column names that carry units or currency',
  'an older template passed between teams for years, with odd abbreviations and typos',
  'a multinational\'s global template, with American or British spellings',
];

/** The request for one round of one kind: a JSON list of header rows, each naming its field by key. */
export function headerPrompt(kind: SheetKind, round: number, perReply = 5): string {
  const spec = SHEET_KINDS[kind];
  const fields = spec.fields.map((f) => `- ${f.key}: ${f.label}${f.hint ? ` (${f.hint})` : ''}`).join('\n');
  return `You help test a logistics company's spreadsheet import with invented data. The import reads "${spec.label}" sheets with these columns (key: meaning):\n${fields}\n\nWrite ${perReply} different header rows that ${STYLES[round % STYLES.length]} might really use for such a sheet. In each row, give a realistic header for as many of the columns as such a sheet would have, worded the way that sender would word it: abbreviations, units in brackets, other common words. Do not reuse the meanings' exact wording every time. Answer with JSON only, no commentary: {"rows":[{"<key>":"<header>", ...}, ...]}, using only the keys listed above.`;
}

export type Variant = Record<string, string>;

/** The header rows in a reply, with only known keys, short single-line text and no duplicates within a row. */
export function parseVariants(reply: string, kind: SheetKind): Variant[] {
  let j: unknown;
  try {
    j = jsonFrom(reply);
  } catch {
    return [];
  }
  const rows = (j as { rows?: unknown })?.rows;
  if (!Array.isArray(rows)) return [];
  const keys = new Set(SHEET_KINDS[kind].fields.map((f) => f.key));
  const out: Variant[] = [];
  for (const r of rows.slice(0, 12)) {
    if (!r || typeof r !== 'object') continue;
    const v: Variant = {};
    const seen = new Set<string>();
    for (const [k, h] of Object.entries(r as Record<string, unknown>)) {
      if (!keys.has(k) || typeof h !== 'string') continue;
      const t = h.replace(/[\r\n\t]+/g, ' ').replace(/[@`<>|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!t || seen.has(normHeader(t))) continue;
      seen.add(normHeader(t));
      v[k] = t;
    }
    if (Object.keys(v).length >= 2) out.push(v);
  }
  return out;
}

export interface Finding {
  kind: SheetKind;
  /** the field the header was meant for */
  field: string;
  header: string;
  /** missed: no field took it; wrong: another field took it */
  what: 'missed' | 'wrong';
  /** for 'wrong', the field the OS gave it to */
  took?: string;
}

/** The OS's guess on one header row, against what each header was meant to be. */
export function scoreVariant(kind: SheetKind, v: Variant): { headers: number; right: number; findings: Finding[] } {
  const headers = Object.values(v);
  const m = guessMapping(headers, kind);
  const owner = new Map(Object.entries(m).filter(([, h]) => h).map(([k, h]) => [h, k]));
  const findings: Finding[] = [];
  let right = 0;
  for (const [field, header] of Object.entries(v)) {
    const took = owner.get(header);
    if (took === field) right++;
    else if (took) findings.push({ kind, field, header, what: 'wrong', took });
    else findings.push({ kind, field, header, what: 'missed' });
  }
  return { headers: headers.length, right, findings };
}

export interface Tally {
  kind: SheetKind;
  field: string;
  what: 'missed' | 'wrong';
  took?: string;
  /** header as first seen -> how many rows used it (counted by its normalised form) */
  headers: Map<string, number>;
}

/** Findings grouped by kind, field and what went wrong, each header counted once per row that used it. */
export function tally(findings: Finding[]): Tally[] {
  const by = new Map<string, Tally>();
  const first = new Map<string, string>();
  for (const f of findings) {
    const key = `${f.kind}|${f.field}|${f.what}|${f.took ?? ''}`;
    const t = by.get(key) ?? { kind: f.kind, field: f.field, what: f.what, took: f.took, headers: new Map() };
    const n = normHeader(f.header);
    const shown = first.get(`${key}|${n}`) ?? f.header;
    first.set(`${key}|${n}`, shown);
    t.headers.set(shown, (t.headers.get(shown) ?? 0) + 1);
    by.set(key, t);
  }
  const total = (t: Tally) => [...t.headers.values()].reduce((a, b) => a + b, 0);
  return [...by.values()].sort((a, b) => (a.what === b.what ? total(b) - total(a) : a.what === 'wrong' ? -1 : 1));
}

const label = (kind: SheetKind, key?: string) => SHEET_KINDS[kind].fields.find((f) => f.key === key)?.label ?? key ?? '';

/** The issue text: what was tried, then each miss with its headers. Wrong guesses first: they put a value in the wrong column. */
export function miningMarkdown(r: { date: string; runUrl?: string; rows: number; headers: number; right: number; tallies: Tally[]; docs?: string[]; languages?: string; used: number; budget: number; note: string }): string {
  const pct = r.headers ? Math.round((100 * r.right) / r.headers) : 0;
  const lines = [
    `Weekly format mining, ${r.date}${r.runUrl ? ` ([run](${r.runUrl}))` : ''}. Synthetic data only: a free model proposed ${r.rows} header rows across the ${KINDS.length} sheet kinds, and the OS mapped ${r.right} of ${r.headers} headers (${pct}%) to the column each was meant for.`,
    '',
    'These are leads, not facts: a person decides which headers become aliases in `SHEET_KINDS` (`src/kernel/sheets.ts`). Leave out words that can mean more than one column, and keep `tests/logic/sheettest.ts` green (no header may mean two fields).',
  ];
  const wrong = r.tallies.filter((t) => t.what === 'wrong');
  const missed = r.tallies.filter((t) => t.what === 'missed');
  const hs = (t: Tally) => [...t.headers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, n]) => `"${h}"${n > 1 ? ` ×${n}` : ''}`).join(', ');
  if (wrong.length) {
    lines.push('', '### Taken for the wrong column', '', '| Sheet | Meant for | Taken as | Headers |', '|---|---|---|---|');
    for (const t of wrong.slice(0, 25)) lines.push(`| ${SHEET_KINDS[t.kind].label} | ${label(t.kind, t.field)} | ${label(t.kind, t.took)} | ${hs(t)} |`);
  }
  if (missed.length) {
    lines.push('', '### Not recognised', '', '| Sheet | Column | Headers |', '|---|---|---|');
    for (const t of missed.slice(0, 40)) lines.push(`| ${SHEET_KINDS[t.kind].label} | ${label(t.kind, t.field)} | ${hs(t)} |`);
  }
  if (!wrong.length && !missed.length) lines.push('', 'Every proposed header was mapped to its column.');
  if (r.docs?.length) lines.push('', '### Shipping documents rewritten in other layouts', '', ...r.docs.map((d) => `- ${d}`));
  if (r.languages) lines.push('', r.languages);
  lines.push('', `OpenRouter requests: ${r.used} of ${r.budget} (${r.note}).`, '', '_Opened by the Format mining workflow._');
  return lines.join('\n');
}
