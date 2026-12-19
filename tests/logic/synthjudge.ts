// A second opinion from a free model on the synthetic 4PL test (#477): `pnpm check synthjudge`.
//
// Two steps, because the model is reached through the manual "OpenRouter free model" workflow, not from here:
//
//   SYNTH_JUDGE=prompts  (default) writes tests/synth/out/or/<name>.prompt.txt, one per workflow run:
//                        - docs-1..3: clean synthetic documents for the model to rewrite messily, values kept
//                        - audit-1..2: invoice lines with the audit's evidence, for the model to judge
//                        - track-1: alerts with each shipment's milestones, for the model to judge
//   SYNTH_JUDGE=score    reads tests/synth/out/or/<name>.reply.txt (the reply text from each run's log) and
//                        scores: how the rule-based document reader copes with the messier documents, and how
//                        often the model agrees with the planted truth and with the OS.
//
// Everything here is invented (Meridian Chain Partners); run pages of a public repository are public.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { buildSynth4pl } from '../synth/synth4pl';
import type { ShipmentState } from '../../src/kernel/types';
import { applyReference } from '../../src/kernel/ref';
import { applyLanes } from '../../src/kernel/lanes';
import { projectReference } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { docHits, projectDocs } from '../../src/kernel/docs';
import { matchInvoices, projectAudit } from '../../src/kernel/audit';
import { readDocument, invoiceOf } from '../../src/kernel/docread';

const mode = process.env.SYNTH_JUDGE ?? 'prompts';
const now = Number(process.env.SYNTH_NOW ?? Date.UTC(2026, 11, 19, 12));
const out = new URL(`file://${process.cwd()}/tests/synth/out/or/`);
mkdirSync(out, { recursive: true });

const s = buildSynth4pl({ seed: 11, now, scale: 0.5 });
const ref = projectReference(s.events);
applyReference(ref, true);
applyLanes(ref.lanes, true);
const ships = project(s.events, now);
const docsP = projectDocs(s.events);
const exceptions = deriveExceptions(ships, s.events, now, Infinity, docHits(ships, docsP));
const matched = matchInvoices(projectAudit(s.events, ships, new Map()));

// a small deterministic shuffle so the planted items are not in a tell-tale order
let r = 7;
const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
const shuffle = <T,>(a: T[]) => a.map((x) => [rnd(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
const day = (t?: number) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '—');

// ---- documents to rewrite ----
const docPlanted = new Set(s.truth.planted.filter((p) => p.kind.startsWith('doc_')).map((p) => p.docId));
const cleanDocs = s.docTexts.filter((d) => !docPlanted.has(d.docId));
const pickDocs = [
  ...cleanDocs.filter((d) => d.name.startsWith('Bill of lading')).slice(0, 3),
  ...cleanDocs.filter((d) => d.name.startsWith('Air waybill')).slice(0, 3),
  ...cleanDocs.filter((d) => d.name.startsWith('Commercial invoice')).slice(0, 3),
];
const docGroups = [0, 1, 2].map((g) => [pickDocs[g], pickDocs[g + 3], pickDocs[g + 6]].filter(Boolean));
const docPrompt = (docs: typeof pickDocs) =>
  `You help test a freight forwarder's document reader with invented data. Rewrite each document below the way it might really arrive from a carrier or shipper: a different layout, different wording for the field labels (the synonyms and abbreviations real bills of lading, air waybills and commercial invoices use), some boilerplate, a stamp line or a table. Keep every value exactly as given: names, numbers, codes, weights, amounts and currencies, character for character. Do not invent any new reference numbers, containers or amounts. Output only the documents, each starting with a line "=== DOC n ===" (n as numbered below), plain text, no commentary.\n\n` +
  docs.map((d, i) => `=== DOC ${i + 1} ===\n${d.text}`).join('\n\n');

// ---- audit lines to judge ----
type Item = { id: string; truth: 'problem' | 'fine'; os: 'flagged' | 'passed'; text: string; kind: string };
const invById = new Map(matched.invoices.map((i) => [i.id, i]));
const lineItems: Item[] = [];
const plantedLine = new Map<string, string>();
for (const p of s.truth.planted) if (p.invoiceId && p.line != null) plantedLine.set(`${p.invoiceId}#${p.line}`, p.kind);
const flagged = (st: string) => !['ok', 'pass', 'accepted', 'under'].includes(st);
const describe = (invId: string, n: number) => {
  const inv = invById.get(invId)!;
  const m = inv.matches.find((x) => x.n === n)!;
  const sh = m.shipmentId ? ships.get(m.shipmentId) : undefined;
  const leg = sh?.legs.find((l) => l.seq === m.legSeq) ?? sh?.legs[0];
  return `Carrier invoice ${inv.number} dated ${day(inv.date)}, line ${n}: "${m.description}" billed ${inv.ccy} ${m.amount.toFixed(2)}${m.expected != null ? `; the contract works out to ${inv.ccy} ${m.expected.toFixed(2)}` : '; no contract amount found'}. Basis: ${m.why}. Shipment ${sh?.plan.ref ?? m.ref ?? 'not matched'}${leg ? `, ${leg.mode} leg, delivered ${day(sh?.actualDelivery)}` : ''}.`;
};
const take = (kinds: string[], n: number, os?: 'flagged' | 'passed') => {
  const got: Item[] = [];
  for (const [key, kind] of plantedLine) {
    if (!kinds.includes(kind) || got.length >= n) continue;
    const [invId, ln] = key.split('#');
    const m = invById.get(invId)?.matches.find((x) => x.n === Number(ln));
    if (!m) continue;
    const st = flagged(m.status) ? 'flagged' : 'passed';
    if (os && st !== os) continue;
    got.push({ id: '', truth: kind === 'within_tolerance' ? 'fine' : 'problem', os: st, kind, text: describe(invId, Number(ln)) });
  }
  return got;
};
lineItems.push(...take(['base_overcharge', 'wrong_equipment_rate', 'old_rate_after_revision', 'fuel_overbilled', 'demurrage_inflated'], 6, 'flagged'));
lineItems.push(...take(['base_overcharge'], 4, 'passed')); // the small overcharges the fixed tolerance lets through (#483)
lineItems.push(...take(['within_tolerance'], 3));
lineItems.push(...take(['unexpected_charge', 'rebilled_line'], 2, 'flagged'));
// clean lines, and the rare wrong alarm on an invoice with nothing planted
const cleanInv = s.truth.cleanInvoices.map((id) => invById.get(id)!).filter(Boolean);
for (const inv of cleanInv.filter((i) => i.status !== 'Clean').slice(0, 2))
  for (const m of inv.matches.filter((x) => flagged(x.status)).slice(0, 1)) lineItems.push({ id: '', truth: 'fine', os: 'flagged', kind: 'clean_flagged', text: describe(inv.id, m.n) });
for (const inv of cleanInv.filter((i) => i.status === 'Clean').slice(0, 5)) lineItems.push({ id: '', truth: 'fine', os: 'passed', kind: 'clean', text: describe(inv.id, inv.matches[0].n) });
const auditItems = shuffle(lineItems).map((x, i) => ({ ...x, id: `A${i + 1}` }));
const auditGroups = [auditItems.slice(0, Math.ceil(auditItems.length / 2)), auditItems.slice(Math.ceil(auditItems.length / 2))];
const auditPrompt = (items: Item[]) =>
  `You are a freight audit analyst at an Indian 4PL checking carrier invoice lines against contracts. The data is invented. For each line below decide: "pay" (the line is right, or the difference is too small to chase), "dispute" (the carrier billed more than it should, or billed something it should not), or "unsure". Small differences of a few rupees from rounding are normal. Answer with one line per item, exactly in the form "A1: pay | one short reason", nothing else.\n\n` +
  items.map((x) => `${x.id}. ${x.text}`).join('\n');

// ---- alerts to judge ----
const trackPlanted = new Map<string, string>();
for (const p of s.truth.planted) if (p.shipmentId && ['overdue_milestone', 'eta_drift', 'customs_dwell', 'silent_truck', 'eway_expiry', 'skipped_milestone', 'missing_pod'].includes(p.kind)) trackPlanted.set(p.shipmentId, p.kind);
const naturalIds = new Set(s.truth.shipments.filter((x) => x.natural).map((x) => x.id));
const timeline = (sh: ShipmentState) =>
  sh.legs
    .map((l) => `leg ${l.seq} ${l.mode} ${l.from}→${l.to}: ` + l.milestones.map((m) => `${m.code} plan ${day(m.plannedAt)}${m.act ? ` actual ${day(m.act)}` : m.est ? ` estimate ${day(m.est)}` : ' not reported'}`).join('; '))
    .join('\n   ');
const alertItems: Item[] = [];
const seen = new Set<string>();
for (const x of exceptions) {
  if (seen.has(x.shipmentId) || x.rule === 'DOC_MISMATCH') continue;
  const sh = ships.get(x.shipmentId);
  if (!sh) continue;
  const kind = trackPlanted.get(x.shipmentId) ?? (naturalIds.has(x.shipmentId) ? 'natural' : 'unplanted');
  if (alertItems.filter((a) => a.kind === kind).length >= 2) continue;
  seen.add(x.shipmentId);
  alertItems.push({ id: '', truth: kind === 'unplanted' ? 'fine' : 'problem', os: 'flagged', kind, text: `Alert "${x.title}" (${x.rule}): ${x.detail}\n   Shipment ${sh.plan.ref}, now ${day(now)}:\n   ${timeline(sh)}` });
}
const trackItems = shuffle(alertItems).map((x, i) => ({ ...x, id: `T${i + 1}` }));
const trackPrompt = (items: Item[]) =>
  `You are a control-tower analyst at a 4PL. The data is invented. For each alert below, look at the shipment's planned and actual milestones and decide: "act" (the alert points at a real problem someone should look at today), "noise" (a false alarm or nothing worth doing), or "unsure". Answer with one line per item, exactly in the form "T1: act | one short reason", nothing else.\n\n` +
  items.map((x) => `${x.id}. ${x.text}`).join('\n\n');

const prompts: Record<string, string> = {};
docGroups.forEach((g, i) => (prompts[`docs-${i + 1}`] = docPrompt(g)));
auditGroups.forEach((g, i) => (prompts[`audit-${i + 1}`] = auditPrompt(g)));
const half = Math.ceil(trackItems.length / 2);
prompts['track-1'] = trackPrompt(trackItems.slice(0, half));
prompts['track-2'] = trackPrompt(trackItems.slice(half));

if (mode === 'prompts') {
  for (const [k, v] of Object.entries(prompts)) writeFileSync(new URL(`${k}.prompt.txt`, out), v);
  writeFileSync(new URL('key.json', out), JSON.stringify({ auditItems, trackItems, docs: docGroups.map((g) => g.map((d) => d.name)) }, null, 1));
  console.log(Object.entries(prompts).map(([k, v]) => `${k}: ${v.length} characters`).join('\n'));
  console.log(`audit items ${auditItems.length} (${auditItems.map((x) => x.kind).join(', ')})`);
  console.log(`alert items ${trackItems.length} (${trackItems.map((x) => x.kind).join(', ')})`);
} else {
  const reply = (k: string) => (existsSync(new URL(`${k}.reply.txt`, out)) ? readFileSync(new URL(`${k}.reply.txt`, out), 'utf8') : '');
  // documents: fields the rule reader finds in the original and in the messier copy
  let fieldsOrig = 0,
    fieldsKept = 0,
    kindKept = 0,
    docsN = 0;
  const lost: Record<string, number> = {};
  const wrong: string[] = [];
  docGroups.forEach((g, gi) => {
    const parts = reply(`docs-${gi + 1}`).split(/^=== DOC (\d+) ===\s*$/m);
    g.forEach((d, i) => {
      const at = parts.indexOf(String(i + 1));
      if (at < 0) return;
      const messy = parts[at + 1] ?? '';
      docsN++;
      const a = readDocument(d.text),
        b = readDocument(messy);
      if (a.kind === b.kind) kindKept++;
      const bf = new Map(b.fields.map((f) => [f.key, f.value]));
      for (const f of a.fields) {
        fieldsOrig++;
        const v = bf.get(f.key);
        // the same value in capitals, or with its UN/LOCODE in brackets, is the same value
        const same = (x?: string) => (x ?? '').toLowerCase().replace(/\s*\([a-z]{5}\)$/, '').replace(/\s+/g, ' ').trim();
        if (v && same(v) === same(f.value)) fieldsKept++;
        else {
          lost[f.key] = (lost[f.key] ?? 0) + 1;
          if (v) wrong.push(`${d.name} ${f.key}: "${f.value}" read as "${v}"`);
        }
      }
      const ia = invoiceOf(a),
        ib = invoiceOf(b);
      if (ia && (!ib || ib.total !== ia.total)) wrong.push(`${d.name} total: ${ia.total} read as ${ib?.total ?? 'nothing'}`);
    });
  });
  console.log(`Messier documents: ${docsN} read; document kind kept on ${kindKept}; ${fieldsKept} of ${fieldsOrig} fields read the same as from the clean copy`);
  console.log(`  fields lost: ${Object.entries(lost).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
  if (wrong.length) console.log(`  read differently: ${wrong.join('; ')}`);
  const judge = (items: Item[], keys: string[], yes: string) => {
    const said = new Map<string, string>();
    for (const k of keys) for (const m of reply(k).matchAll(/^\s*\**([AT]\d+)\**\s*[:.]\s*\**(\w+)/gm)) said.set(m[1], m[2].toLowerCase());
    let agreeTruth = 0,
      agreeOs = 0,
      answered = 0,
      unsure = 0;
    const rows: string[] = [];
    for (const x of items) {
      const v = said.get(x.id);
      if (!v) continue;
      answered++;
      if (v === 'unsure') {
        unsure++;
        continue;
      }
      const flags = v === yes;
      if (flags === (x.truth === 'problem')) agreeTruth++;
      if (flags === (x.os === 'flagged')) agreeOs++;
      rows.push(`${x.id} ${x.kind}: truth ${x.truth}, OS ${x.os}, model ${v}`);
    }
    return { answered, unsure, agreeTruth, agreeOs, rows, of: items.length };
  };
  const a = judge(auditItems, ['audit-1', 'audit-2'], 'dispute');
  const t = judge(trackItems, ['track-1', 'track-2'], 'act');
  for (const [name, j] of [['Audit lines', a], ['Alerts', t]] as const) {
    console.log(`${name}: model answered ${j.answered} of ${j.of} (${j.unsure} unsure); agreed with the planted truth on ${j.agreeTruth}, with the OS on ${j.agreeOs}`);
    for (const row of j.rows) console.log(`  ${row}`);
  }
}
