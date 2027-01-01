// Weekly digests per role (#211): what moved this week, targets at risk, how far the data can be trusted and the
// top of the KPI tree, built by rules from the screens' own results, each figure linked to the screen it comes
// from. Claude may reword the rule-written text; a rewording that brings in a number the facts do not hold is
// refused (briefing.ts `newNumbers`). Sending by email or Slack is the code session's follow-up through the
// alert channels; here the digest is previewed.
//
//   operations   changes for carriers, lanes, modes and places; carrier and lane targets; the carriers whose
//                data scores poorly; on time and exceptions at the top of the tree
//   account      changes for clients and the whole book; client targets; data quality by client; the
//                client-safe top of the tree. Nothing internal
//   leadership   the largest changes anywhere, every target at risk, the overall data score and every top
//                measure, cost included
import type { Finding } from './changes';
import type { TargetView } from './mtargets';
import type { Score } from './dataquality';
import type { KpiNode } from './kpitree';
import { MEASURE, VERDICT_TEXT } from './metrics';
import { POOR } from './dataquality';
import { measureShown, type TeamKind } from './teamkind';

export type DigestRole = 'ops' | 'account' | 'leadership';
export const DIGEST_ROLE_LABEL: Record<DigestRole, string> = { ops: 'Operations', account: 'Account managers', leadership: 'Leadership' };
/** The Analytics tab an item opens. */
export type DigestTab = 'changes' | 'targets' | 'dq' | 'tree';
export interface DigestItem {
  key: string;
  text: string; // one line, with its figures
  tab: DigestTab;
  tone?: 'warn' | 'ok';
}
export interface DigestSection {
  title: string;
  tab: DigestTab;
  items: DigestItem[];
  empty: string;
}
export interface Digest {
  role: DigestRole;
  weekEnding: number;
  simulated: boolean;
  sections: DigestSection[];
}
export interface DigestInput {
  role: DigestRole;
  now: number;
  simulated: boolean;
  findings: Finding[];
  targets: TargetView[];
  carriers: Score[];
  clients: Score[];
  tree: KpiNode[]; // the internal tree; the client-safe parts are picked from it
  label: { client: (k: string) => string; carrier: (k: string) => string };
  /** a shipper team (#494) gets no revenue or margin line; a 4PL when absent */
  kind?: TeamKind;
}
export const MAX_ITEMS = 5;

/** Which digest lines a queue shows, by the tone each line states. */
export type DigestQueue = 'attention' | 'good' | 'other' | 'all';
export function filterDigestItems<T extends { tone?: DigestItem['tone'] }>(list: readonly T[], queue: DigestQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((x) => x.tone === 'warn');
  if (queue === 'good') return list.filter((x) => x.tone === 'ok');
  return list.filter((x) => x.tone !== 'warn' && x.tone !== 'ok');
}
const OPS_DIMS = new Set(['carrier', 'lane', 'carrierLane', 'mode', 'origin', 'destination']);
const fmt = (m: string, v: number) => MEASURE[m].format(v);
const range = (m: string, c: { lo?: number; hi?: number }) => (c.lo != null && c.hi != null ? ` (${fmt(m, c.lo)} to ${fmt(m, c.hi)})` : '');

export function buildDigest(i: DigestInput): Digest {
  const internalOk = i.role === 'leadership';
  // what changed
  const own = i.findings.filter((f) => !f.explainedBy && (f.verdict === 'worse' || f.verdict === 'better' || f.verdict === 'changed') && (internalOk || !MEASURE[f.measure]?.internal) && measureShown(i.kind ?? '4pl', f.measure));
  const pick = own.filter((f) => (i.role === 'ops' ? f.dim != null && OPS_DIMS.has(f.dim) : i.role === 'account' ? f.dim === 'client' || f.dim == null : true)).sort((a, b) => b.impact - a.impact);
  const changes: DigestItem[] = pick.slice(0, MAX_ITEMS).map((f) => ({
    key: `ch:${f.measure}:${f.dim}:${f.key}`,
    text: `${f.label}: ${MEASURE[f.measure].name.toLowerCase()} ${fmt(f.measure, f.now.value)} this week against ${fmt(f.measure, f.before.value)} before, ${VERDICT_TEXT[f.verdict]} (${f.now.n} shipments)`,
    tab: 'changes',
    tone: f.verdict === 'worse' ? 'warn' : f.verdict === 'better' ? 'ok' : undefined,
  }));
  // targets
  const tg = i.targets.filter((t) => (t.standing === 'unlikely' || t.standing === 'uncertain') && (internalOk || !MEASURE[t.measure]?.internal) && measureShown(i.kind ?? '4pl', t.measure) && (i.role === 'ops' ? t.dim === 'carrier' || t.dim === 'lane' : i.role === 'account' ? t.dim === 'client' || t.dim === 'all' : true));
  const targets: DigestItem[] = tg.slice(0, MAX_ITEMS).map((t) => ({
    key: `tg:${t.measure}:${t.dim}:${t.key}`,
    text: `${t.label}: ${MEASURE[t.measure].name.toLowerCase()} target ${MEASURE[t.measure].better === 'high' ? 'at least' : 'at most'} ${fmt(t.measure, t.value)}, forecast ${fmt(t.measure, t.ahead!.mid)} (${fmt(t.measure, t.ahead!.lo)} to ${fmt(t.measure, t.ahead!.hi)}) over the next 4 weeks: ${t.standing === 'unlikely' ? 'unlikely to be met' : 'uncertain'}`,
    tab: 'targets',
    tone: t.standing === 'unlikely' ? 'warn' : undefined,
  }));
  // data quality
  const scores = i.role === 'account' ? i.clients : i.carriers;
  const name = i.role === 'account' ? i.label.client : i.label.carrier;
  const poor = scores.filter((s) => s.score != null && s.score < POOR).sort((a, b) => a.score! - b.score!);
  const dq: DigestItem[] =
    i.role === 'leadership'
      ? (() => {
          const all = i.carriers.filter((s) => s.score != null);
          if (!all.length) return [];
          const ships = all.reduce((a, s) => a + s.shipments, 0);
          const avg = all.reduce((a, s) => a + s.score! * s.shipments, 0) / Math.max(1, ships);
          return [{ key: 'dq:all', text: `Data quality ${Math.round(avg)} out of 100 across ${all.length} carriers, ${poor.length} of them below ${POOR}`, tab: 'dq' as const, tone: poor.length ? ('warn' as const) : undefined }];
        })()
      : poor.slice(0, MAX_ITEMS).map((s) => ({ key: `dq:${s.key}`, text: `${name(s.key)}: data quality ${Math.round(s.score!)} out of 100 over ${s.shipments} shipments`, tab: 'dq' as const, tone: 'warn' as const }));
  // the top of the KPI tree
  const keep = i.role === 'ops' ? ['onTime', 'exceptions'] : i.role === 'account' ? ['onTime', 'exceptions', 'intensity'] : ['onTime', 'exceptions', 'costPerKg', 'intensity'];
  const kpis: DigestItem[] = i.tree
    .filter((n) => keep.includes(n.measure) && n.cell.value != null)
    .map((n) => ({
      key: `kpi:${n.measure}`,
      text: `${MEASURE[n.measure].name} ${fmt(n.measure, n.cell.value!)}${range(n.measure, n.cell)} over ${n.cell.n} shipments, ${VERDICT_TEXT[n.verdict]}${MEASURE[n.measure].estimate ? ' (an estimate)' : ''}`,
      tab: 'tree' as const,
      tone: n.verdict === 'worse' ? ('warn' as const) : n.verdict === 'better' ? ('ok' as const) : undefined,
    }));
  return {
    role: i.role,
    weekEnding: i.now,
    simulated: i.simulated,
    sections: [
      { title: 'At a glance', tab: 'tree', items: kpis, empty: 'No delivered shipments in the period.' },
      { title: 'What changed this week', tab: 'changes', items: changes, empty: 'Nothing changed by more than chance this week.' },
      { title: 'Targets at risk', tab: 'targets', items: targets, empty: 'No target is at risk.' },
      { title: 'Can the figures be trusted', tab: 'dq', items: dq, empty: 'Every source scores well on data quality.' },
    ],
  };
}

/** The digest in a few short paragraphs, written by rules from the items alone. */
export function digestByRules(d: Digest): string {
  const out: string[] = [];
  for (const s of d.sections) out.push(s.items.length ? `${s.title}: ${s.items.map((x) => x.text).join('; ')}.` : `${s.title}: ${s.empty}`);
  if (d.simulated) out.push('These figures come from the sandbox and are simulated.');
  return out.join('\n\n');
}
/** The facts handed to Claude: every line with its figures, nothing else. */
export function digestFacts(d: Digest): string {
  return [`Weekly digest for: ${DIGEST_ROLE_LABEL[d.role]}`, d.simulated ? 'Data: sandbox, simulated figures (say so).' : 'Data: live workspace.', ...d.sections.map((s) => `${s.title}:\n${s.items.length ? s.items.map((x) => `- ${x.text}`).join('\n') : `- ${s.empty}`}`)].join('\n\n');
}
