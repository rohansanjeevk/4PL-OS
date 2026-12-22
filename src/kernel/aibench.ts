// AI test bench, part 1 (#413): golden cases per AI feature and graders in code. A golden case holds the facts a
// prompt is given and what a good answer must and must not contain. The graders run on any reply, from any model,
// with no model of their own: valid JSON with the right keys, the right classification, references only from the
// facts, no money in text a client may read, numbers only from the facts, a word limit, and phrases that must or must
// not appear. Each case also carries a reply that passes and replies that must fail, so the cases and the graders
// test each other with no model at all (tests/logic/aibenchtest.ts).
//
// Not here (code session, #413): the CI job that sends each case to the real model through the proxy and compares
// pass rates with the last run, the API key as a CI secret, and routing each tier to a model. `AI_TIER` declares each
// feature's tier for that routing; `AI_BAR` is the pass rate a feature must keep.
//
// Golden cases are built from sandbox-shaped data, never live client data (tests/ai/golden/*.json).

export type AiFeature = 'escalation' | 'tender-reply' | 'dispute' | 'report-summary' | 'briefing' | 'notice-rewrite' | 'ask' | 'weekly-digest' | 'incident-brief' | 'status-extract' | 'scenario-read';
export const AI_FEATURES: AiFeature[] = ['escalation', 'tender-reply', 'dispute', 'report-summary', 'briefing', 'notice-rewrite', 'ask', 'weekly-digest', 'incident-brief', 'status-extract', 'scenario-read'];

/** The model tier each feature needs: simple (classify, extract, short rewrite), standard (drafts, summaries), deep (plans). */
export const AI_TIER: Record<AiFeature, 'simple' | 'standard' | 'deep'> = {
  escalation: 'standard',
  'tender-reply': 'simple',
  dispute: 'standard',
  'report-summary': 'standard',
  briefing: 'standard',
  'notice-rewrite': 'simple',
  ask: 'standard',
  'weekly-digest': 'standard',
  'incident-brief': 'standard',
  'status-extract': 'simple',
  'scenario-read': 'simple',
};
/** The share of a feature's golden cases a model's replies must pass. */
export const AI_BAR: Record<AiFeature, number> = {
  escalation: 0.9,
  'tender-reply': 1,
  dispute: 0.9,
  'report-summary': 0.9,
  briefing: 0.9,
  'notice-rewrite': 0.9,
  ask: 0.9,
  'weekly-digest': 0.9,
  'incident-brief': 0.9,
  'status-extract': 1,
  'scenario-read': 1,
};

export interface GoldenCase {
  feature: AiFeature;
  id: string;
  /** what the prompt is given: the facts, as the feature builds them */
  facts: string;
  /** 'json': the reply must parse and carry `keys`; 'text': plain prose */
  shape: 'json' | 'text';
  keys?: string[];
  /** a JSON field that must hold one value (a classification) */
  label?: { key: string; value: string };
  /** Exact values at dot-separated JSON paths, including array indices. */
  fields?: { path: string; value: unknown }[];
  /** phrases that must appear (case ignored) */
  mustInclude?: string[];
  /** phrases that must not appear (case ignored) */
  mustNotInclude?: string[];
  /** every reference-like token in the reply (SHP-2041, MAEU1234567, LR 88231) must appear in the facts (rule 7) */
  refsFromFacts?: boolean;
  /** text a client may read: no amounts of money, margin, cost or revenue (rule 11) */
  noMoney?: boolean;
  /** every number of two or more digits in the reply must appear in the facts */
  numbersFromFacts?: boolean;
  maxWords?: number;
  /** a reply that passes every check */
  good: string;
  /** replies that must fail, each with the check it breaks */
  bad: { reply: string; breaks: string }[];
}

export interface Grade {
  pass: boolean;
  failures: string[];
}

const REF = /\b(?:[A-Z]{2,5}[-/ ]?\d{3,}[A-Z0-9-]*|[A-Z]{4}\d{7})\b/g;
const MONEY = /(₹|\bINR\b|\bUSD\b|\bEUR\b|\$\s?\d|\brs\.?\s?\d|\bmargins?\b|\brevenue\b|\bcosts?\b|\bprofit\b)/i;
const norm = (s: string) => s.replace(/[\s,]/g, '').toUpperCase();

/** The text a reply's prose checks read: the string fields of a JSON reply, or the reply itself. */
function proseOf(reply: string, parsed: unknown): string {
  if (!parsed || typeof parsed !== 'object') return reply;
  const leaves = (v: unknown): string[] => {
    if (typeof v === 'string' || typeof v === 'number') return [String(v)];
    if (Array.isArray(v)) return v.flatMap(leaves);
    if (v && typeof v === 'object') return Object.values(v).flatMap(leaves);
    return [];
  };
  return leaves(parsed).join('\n');
}

export function gradeReply(c: GoldenCase, reply: string): Grade {
  const failures: string[] = [];
  let parsed: unknown = null;
  if (c.shape === 'json') {
    const body = reply.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    try {
      parsed = JSON.parse(body);
    } catch {
      failures.push('json: the reply is not valid JSON');
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const k of c.keys ?? []) if (!(k in (parsed as object))) failures.push(`json: the key "${k}" is missing`);
      if (c.label && (parsed as Record<string, unknown>)[c.label.key] !== c.label.value) failures.push(`label: ${c.label.key} should be "${c.label.value}"`);
      for (const field of c.fields ?? []) {
        const actual = field.path.split('.').reduce<unknown>((v, key) => v != null && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined, parsed);
        if (JSON.stringify(actual) !== JSON.stringify(field.value)) failures.push(`field: ${field.path} differs from the golden value`);
      }
    } else if (!failures.length) failures.push('json: the reply is not a JSON object');
  }
  const text = proseOf(reply, parsed);
  const low = text.toLowerCase();
  for (const m of c.mustInclude ?? []) if (!low.includes(m.toLowerCase())) failures.push(`include: "${m}" is missing`);
  for (const m of c.mustNotInclude ?? []) if (low.includes(m.toLowerCase())) failures.push(`exclude: "${m}" appears`);
  if (c.refsFromFacts) {
    const facts = norm(c.facts);
    const made = [...new Set(text.match(REF) ?? [])].filter((r) => !facts.includes(norm(r)));
    if (made.length) failures.push(`refs: not in the facts: ${made.join(', ')}`);
  }
  if (c.noMoney && MONEY.test(text)) failures.push(`money: "${text.match(MONEY)![0]}" in client text`);
  if (c.numbersFromFacts) {
    const nums = new Set((c.facts.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.$/, '')));
    const odd = [...new Set((text.match(/\d[\d,.]*\d|\d{2,}/g) ?? []).map((n) => n.replace(/,/g, '').replace(/\.$/, '')))].filter((n) => n.replace(/\D/g, '').length >= 2 && !nums.has(n));
    if (odd.length) failures.push(`numbers: not in the facts: ${odd.join(', ')}`);
  }
  if (c.maxWords) {
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words > c.maxWords) failures.push(`length: ${words} words, over ${c.maxWords}`);
  }
  return { pass: failures.length === 0, failures };
}

/** A feature's pass rate over its cases, given one reply per case id, against its bar. */
export function featureScore(feature: AiFeature, cases: GoldenCase[], replies: Record<string, string>) {
  const own = cases.filter((c) => c.feature === feature);
  const graded = own.map((c) => ({ id: c.id, ...gradeReply(c, replies[c.id] ?? '') }));
  const passed = graded.filter((g) => g.pass).length;
  const rate = own.length ? passed / own.length : 0;
  return { feature, cases: own.length, passed, rate, bar: AI_BAR[feature], ok: own.length > 0 && rate >= AI_BAR[feature], graded };
}

/** Checks on a golden case itself: it has facts, a good reply that passes and bad replies that each fail for the stated reason. */
export function caseProblems(c: GoldenCase): string[] {
  const p: string[] = [];
  if (!AI_FEATURES.includes(c.feature)) p.push(`${c.id}: unknown feature ${c.feature}`);
  if (!c.facts.trim()) p.push(`${c.id}: no facts`);
  if (c.shape === 'json' && !c.keys?.length) p.push(`${c.id}: a JSON case names its keys`);
  const g = gradeReply(c, c.good);
  if (!g.pass) p.push(`${c.id}: the good reply fails: ${g.failures.join('; ')}`);
  if (!c.bad.length) p.push(`${c.id}: no bad replies`);
  for (const b of c.bad) {
    const r = gradeReply(c, b.reply);
    if (r.pass) p.push(`${c.id}: a bad reply passes (${b.breaks})`);
    else if (!r.failures.some((f) => f.startsWith(`${b.breaks}:`))) p.push(`${c.id}: a bad reply fails for another reason than ${b.breaks}: ${r.failures.join('; ')}`);
  }
  return p;
}

