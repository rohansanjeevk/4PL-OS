// The quarterly review of one client against its own contract (#126), as Markdown.
// Kept apart from clientcontract.ts because the kernel loads that with the first screen and only a screen needs this (#1392).
import { hrs, inr, MODE_WORD, MODES, sumInr, type ContractState, type PenaltyRow, type Quarter } from './clientcontract';
import { MEASURE, change, VERDICT_TEXT, type Row } from './metrics';
import { CLIENT } from './ref';

const D = 864e5;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
export interface ReviewInput {
  clientId: string;
  q: Quarter;
  now: number;
  rows: Row[]; // the client's deliveries in the quarter (metrics.buildRows)
  before: Row[]; // and in the quarter before
  target: { value: number; source: 'set' | 'default' };
  contract?: ContractState;
  pen: PenaltyRow[];
  credited: { draftInr: number; approvedInr: number };
  exceptions: { type: string; n: number }[];
  refOf: (sid: string) => string;
  simulated: boolean;
}
/** The review pack as Markdown: the client's own results against its own contract. Nothing internal (rule 11). */
export function quarterReview(x: ReviewInput): string {
  const c = CLIENT[x.clientId];
  const L: string[] = [];
  const t = x.contract?.terms;
  const partial = x.now < x.q.to;
  L.push(`# ${c?.name ?? x.clientId}: quarterly review, ${x.q.label}`);
  L.push('');
  L.push(`Deliveries from ${ymd(x.q.from)} to ${ymd(Math.min(x.now, x.q.to - 1))}${partial ? ' (quarter to date)' : ''}.`);
  L.push('');
  if (x.simulated) {
    L.push('_Practice data: every shipment and figure in this pack is simulated._');
    L.push('');
  }
  const ot = MEASURE.onTime.calc(x.rows);
  const fmt = MEASURE.onTime.format;
  L.push(t ? '## Service against the contract' : '## Service against the target');
  L.push('');
  L.push('| Measure | Result |');
  L.push('| --- | --- |');
  L.push(`| Shipments delivered | ${x.rows.length} |`);
  L.push(`| Delivered on time | ${ot.value == null ? '—' : `${fmt(ot.value)} (${x.rows.filter((r) => r.onTime).length} of ${x.rows.length}; range ${fmt(ot.lo ?? 0)} to ${fmt(ot.hi ?? 1)})`} |`);
  L.push(`| On-time target | ${fmt(x.target.value)}${x.target.source === 'default' ? ' (standard, to be agreed)' : ''}${ot.value == null ? '' : ot.value >= x.target.value ? ': met' : (ot.hi ?? 1) >= x.target.value ? ': below, within the range the number of deliveries allows' : ': missed'} |`);
  if (x.before.length || x.rows.length) {
    const ch = change(MEASURE.onTime, x.rows, x.before);
    L.push(`| Against the quarter before | ${ch.delta == null ? 'no deliveries to compare' : `${ch.delta >= 0 ? '+' : '−'}${Math.abs(ch.delta * 100).toFixed(1)} points: ${VERDICT_TEXT[ch.verdict]}`} |`);
  }
  const med = MEASURE.delay?.calc(x.rows);
  if (med?.value != null) L.push(`| Median delivery against plan | ${MEASURE.delay.format(med.value)}${med.lo != null && med.hi != null ? ` (range ${MEASURE.delay.format(med.lo)} to ${MEASURE.delay.format(med.hi)})` : ''} |`);
  L.push('');
  L.push('## What counts as on time');
  L.push('');
  if (t?.late && Object.keys(t.late).length) L.push(`Under the contract a delivery is late when it arrives more than ${MODES.filter((m) => t.late![m] != null).map((m) => `${hrs(t.late![m]!)} after plan by ${MODE_WORD[m]}`).join(', ')}. Other modes use the standard allowance.`);
  else L.push('No allowance is set in a contract for this client, so the standard allowance for each mode applies.');
  L.push('');
  L.push('## On time by mode');
  L.push('');
  L.push('| Mode | Delivered | On time | Range |');
  L.push('| --- | --- | --- | --- |');
  for (const m of MODES) {
    const r = x.rows.filter((y) => y.mode === m);
    if (!r.length) continue;
    const v = MEASURE.onTime.calc(r);
    L.push(`| ${MODE_WORD[m][0].toUpperCase()}${MODE_WORD[m].slice(1)} | ${r.length} | ${v.value == null ? '—' : fmt(v.value)} | ${fmt(v.lo ?? 0)} to ${fmt(v.hi ?? 1)} |`);
  }
  L.push('');
  const late = x.rows.filter((r) => !r.onTime).sort((a, b) => b.delayH - a.delayH);
  L.push('## Late deliveries');
  L.push('');
  if (!late.length) L.push('None in the period.');
  else {
    L.push('| Shipment | Delivered | Against plan |');
    L.push('| --- | --- | --- |');
    for (const r of late.slice(0, 10)) L.push(`| ${x.refOf(r.id)} | ${ymd(r.deliveredAt)} | ${hrs(Math.max(0, r.delayH))} late |`);
    if (late.length > 10) L.push(`| and ${late.length - 10} more | | |`);
  }
  L.push('');
  if (x.exceptions.length) {
    L.push('## Exceptions raised');
    L.push('');
    L.push('| Kind | Count |');
    L.push('| --- | --- |');
    for (const e of x.exceptions.slice(0, 8)) L.push(`| ${e.type} | ${e.n} |`);
    L.push('');
  }
  L.push('## Late-delivery penalties');
  L.push('');
  if (!t) L.push('No contract is on record for this client, so no late-delivery penalty is worked out.');
  else if (!t.penalty) L.push('The contract on record has no late-delivery penalty clause.');
  else {
    const due = sumInr(x.pen);
    L.push(`Clause: ${[t.penalty.perLate ? `${inr(t.penalty.perLate)} per late delivery` : '', t.penalty.perDay ? `${inr(t.penalty.perDay)} per day beyond the allowance` : '', t.penalty.cap ? `capped at ${inr(t.penalty.cap)} per shipment` : ''].filter(Boolean).join(', ')}.`);
    L.push('');
    L.push(`${x.pen.length} deliver${x.pen.length === 1 ? 'y' : 'ies'} in the period fall under it, for ${inr(due)} in total. Credited so far: ${inr(x.credited.approvedInr)}${x.credited.draftInr ? `, with ${inr(x.credited.draftInr)} in credit notes awaiting approval` : ''}.`);
  }
  L.push('');
  const co2 = x.rows.reduce((a, r) => a + r.co2Kg, 0);
  const co2Measured = x.rows.reduce((a, r) => a + (r.co2MeasuredKg ?? 0), 0);
  if (co2 > 0 || co2Measured > 0) {
    L.push('## Emissions');
    L.push('');
    L.push(`${(co2 / 1000).toFixed(1)} tonnes CO₂e across the deliveries in the period: an estimate from distance, weight and mode, not a measured figure.`);
    if (co2Measured > 0) L.push(`A further ${(co2Measured / 1000).toFixed(1)} tonnes CO₂e are on carrier figures or entered GLEC defaults. The two rest on different evidence and are not added.`);
    L.push('');
  }
  if (t && (t.renewalAt != null || t.paymentDays != null)) {
    L.push('## Contract');
    L.push('');
    if (t.ref) L.push(`Contract ${t.ref}.`);
    if (t.paymentDays != null) L.push(`Payment terms: ${t.paymentDays} days from invoice.`);
    if (t.renewalAt != null) L.push(`Ends ${ymd(t.renewalAt)} unless renewed${t.noticeDays ? `; notice of ${t.noticeDays} days is needed, so by ${ymd(t.renewalAt - t.noticeDays * D)}` : ''}.`);
    L.push('');
  }
  return L.join('\n');
}
