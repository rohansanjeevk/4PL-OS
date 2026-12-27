#!/usr/bin/env node
// Check a 4PL OS receipt on your own (issue #1383). Needs only Node 18 or later. It uses none of the app's code, so what it
// checks is written out here in full:
//
//   1. canonical JSON: object keys sorted, undefined values left out, otherwise JSON.stringify;
//   2. a line's hash is SHA-256 (hex) of its salt, "|" and the canonical JSON of its data. A line left out of your copy has
//      only its hash, so the rest can still be checked;
//   3. a link is SHA-256 of the link before it, "|", the line's kind, "|" and its hash. The first starts from SHA-256 of
//      "4pl-os/receipt/1". The digest is the last link;
//   4. a record with a place in a shipment's history: SHA-256 of the link before it followed by the record's canonical JSON must
//      be what the history's seal holds at that place (its first 16 hex characters). A place after the seal is not protected.
//      The links of records that hold an amount are on a line of their own, which a client's copy leaves out;
//   5. what the lines say must fit together: one proposal, one shipment, the amount and the limits the same wherever they are
//      given, the Checker clear, the mode, the day's total, a person's approval before the act, and the records it wrote.
//
// Usage: node tools/verify-receipt.mjs receipt.json [digest you were sent]     exit 0 when every check passes, 1 otherwise
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
}
const NAME = {
  about: 'what this receipt is for', rule: 'what the job is allowed to do', routine: 'the routine a person taught', proposal: 'what was proposed', reason: 'why', evidence: 'evidence it gave',
  fact: 'on record at that moment', event: 'the record itself', seal: 'the seal on the history', sealrest: 'the rest of that seal', check: 'what the Checker found', twin: 'what the network twin showed', mode: 'how far it was allowed to go',
  earned: 'whether it had earned acting alone', limits: 'the limits in force', spent: 'already done alone in the 24 hours before', money: 'the money', decision: 'who decided', people: 'names',
  done: 'what was done', effect: 'what it wrote', outcome: 'how it turned out',
};
const DAY = 864e5;
const rs = (v) => (typeof v === 'number' ? `INR ${v.toLocaleString('en-IN')}` : 'an unknown amount');
const utc = (t) => (typeof t === 'number' && Number.isFinite(t) ? `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'an unknown time');
/** Text from the file, made safe to print in a terminal. */
const safe = (v) => String(v).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 300);

const file = process.argv[2];
if (!file) {
  console.error('Usage: node tools/verify-receipt.mjs receipt.json [digest]');
  process.exit(2);
}
let r;
try {
  r = JSON.parse(readFileSync(file, 'utf8'));
} catch {
  r = null;
}
if (r?.kind !== '4pl-os/receipt' || r.version !== 1 || !Array.isArray(r.lines) || !r.lines.length) {
  console.error('Not a 4PL OS receipt that this script can read.');
  process.exit(1);
}

const bad = [];
const fail = (l, why) => void bad.push(`Line ${l ? `${l.n} (${NAME[l.kind] ?? safe(l.kind)})` : 'missing'}: ${why}`);

// ---- 1 to 3: the lines and their chain ----
let prev = sha('4pl-os/receipt/1');
for (const [i, l] of r.lines.entries()) {
  const at = { n: i + 1, kind: l?.kind };
  const shown = l?.data !== undefined;
  if (l?.n !== i + 1) fail(at, 'a line was added, removed or moved here.');
  if (shown && sha(`${l.salt}|${canon(l.data)}`) !== l.hash) fail(at, 'it was changed after the receipt was made.');
  else if (!shown && !l?.leftOut) fail(at, 'its content is gone, and the copy does not say why.');
  const link = sha(`${prev}|${l?.kind}|${l?.hash}`);
  if (link !== l?.link) fail(at, 'its link does not follow from the line before it: a line was added, removed or replaced.');
  prev = l?.link ?? link; // from the file, so that one bad line is reported once and not for every line after it
}
if (prev !== r.digest) bad.push('The digest is not the last link of the receipt.');

// ---- 4: places in the shipments' histories ----
const shown = r.lines.filter((l) => l && l.data && typeof l.data === 'object');
const all = (kind) => shown.filter((l) => l.kind === kind);
const one = (kind) => {
  const n = r.lines.filter((l) => l?.kind === kind);
  if (n.length > 1) fail(n[1], 'there may be only one of these.');
  return n[0]?.data ? n[0] : undefined;
};
const hidden = (kind) => r.lines.some((l) => l?.kind === kind && !l.data);
let sealedN = 0,
  unsealedN = 0,
  outsideN = 0;
const about = one('about');
if (!about) bad.push('The receipt does not say what it is for.');
const ships = new Set((about?.data.shipments ?? []).map((s) => s.id));
const seals = new Map();
for (const l of all('seal')) {
  const s = l.data;
  if (seals.has(s.shipmentId)) fail(l, 'there are two seals for one history.');
  if (!ships.has(s.shipmentId)) fail(l, 'it is for a shipment this receipt is not about.');
  if (!Array.isArray(s.links) || s.links.length !== s.count) fail(l, 'it does not hold as many links as it says it covers.');
  seals.set(s.shipmentId, { count: s.count, links: [...(s.links ?? [])] });
}
for (const l of all('sealrest')) {
  const s = seals.get(l.data.shipmentId);
  if (!s || l.data.links.length !== s.count || l.data.links.some((x, i) => (x == null) === (s.links[i] == null))) fail(l, 'it does not fit the seal it belongs to.');
  else l.data.links.forEach((x, i) => x != null && (s.links[i] = x));
}
r.lines.forEach((l, i) => {
  if (l?.kind !== 'fact' && l?.kind !== 'effect') return;
  const full = r.lines[i + 1];
  const f = l.data;
  if (full?.kind !== 'event') return fail(l, 'the record behind it is missing.');
  const e = full.data?.event;
  if (f && f.place != null && !ships.has(f.shipmentId)) fail(l, 'it belongs to a shipment this receipt is not about.');
  if (!e) return;
  if (f && (e.id !== f.eventId || e.type !== f.type || e.shipmentId !== f.shipmentId || e.occurredAt !== f.at || e.recordedAt !== f.recordedAt)) fail(l, 'it does not say what the record under it says.');
  const place = full.data.place;
  if (f && (f.place ?? null) !== (place ?? null)) fail(l, 'it gives another place in the history than the record under it.');
  if (place == null) return void outsideN++;
  if (!ships.has(e.shipmentId)) fail(full, 'it belongs to a shipment this receipt is not about.');
  const s = seals.get(e.shipmentId);
  if (!s || place > s.count) {
    unsealedN++;
    if (f?.sealed && !hidden('seal')) fail(l, 'it says it is sealed, and no seal here covers it.');
    return;
  }
  const holds = (n, link) => s.links[n - 1] == null ? hidden('sealrest') : link.slice(0, 16) === s.links[n - 1];
  if (place < 1 || !Number.isInteger(place) || !holds(place, sha(full.data.prev + canon(e))) || (place > 1 && !holds(place - 1, full.data.prev))) fail(full, `it does not match the seal at place ${safe(place)} of the shipment's history.`);
  else sealedN++;
});

// ---- 5: whether the lines fit together ----
const [rule, prop, mode, earned, limits, spent, money, decision, done] = ['rule', 'proposal', 'mode', 'earned', 'limits', 'spent', 'money', 'decision', 'done'].map(one);
for (const [kind, l] of Object.entries({ rule, proposal: prop, mode, limits, money, decision })) if (!l && !hidden(kind)) bad.push(`The receipt has no line for ${NAME[kind]}.`);
if (!r.lines.some((l) => l?.kind === 'check')) bad.push('The receipt has no line for what the Checker found.');
const checks = all('check');
if (prop) {
  const t = prop.data.target;
  if (about && (t.ref !== about.data.reference || prop.data.action !== about.data.action)) fail(prop, 'it is about something else than the receipt says.');
  if (t.shipmentId && !ships.has(t.shipmentId)) fail(prop, 'it names a shipment this receipt is not about.');
  if (rule && (rule.data.action !== prop.data.action || rule.data.contacts !== prop.data.contacts)) fail(rule, 'it is the rule for another action.');
}
if (about && (about.data.state === 'done') !== !!r.lines.find((l) => l?.kind === 'done')) fail(about, 'it does not say truly whether the action was carried out.');
if (done) {
  const d = done.data;
  if (prop && d.proposalId !== prop.data.id) fail(done, 'it carries out another proposal.');
  if (prop && d.at < prop.data.at) fail(done, 'it was done before it was proposed.');
  const wrote = all('effect').map((l) => l.data.eventId);
  if (!hidden('effect') && ([...wrote].sort().join() !== [...d.wrote].sort().join())) fail(done, 'the records it wrote are not the ones listed.');
  if (money && money.data.doneInr !== money.data.proposedInr) fail(money, `${rs(money.data.doneInr)} was spent, and ${rs(money.data.proposedInr)} was proposed.`);
  for (const l of all('effect')) {
    const e = r.lines[r.lines.indexOf(l) + 1]?.data?.event;
    if (e?.type === 'INVOICE_APPROVED' && prop && e.invoiceId !== prop.data.target.id) fail(l, 'it approves another invoice than the one proposed.');
    if (rule && !rule.data.writes.includes(l.data.type)) fail(l, 'this kind of record is not one the action may write.');
  }
  if (d.alone) {
    if (decision && decision.data.by !== 'nobody') fail(decision, 'it says a person decided, and the action was done alone.');
    if (rule && (!rule.data.mayGoAlone || rule.data.contacts !== 'none')) fail(rule, 'this action always needs a person, and it was done alone.');
    if (mode && (mode.data.mode !== 'alone' || mode.data.stopped)) fail(mode, 'it was not set to act alone.');
    if (earned && !earned.data.earned) fail(earned, 'it had not earned acting alone.');
    const last = [...checks].filter((c) => c.data.by !== 'ai').pop();
    for (const c of new Set([...(last ? [last] : []), ...checks.filter((c) => c.data.by === 'ai')])) if (c.data.faults.length) fail(c, 'the Checker had found a fault, so a person had to decide.');
    const twin = one('twin');
    if (rule?.data.triedInTwinFirst && !hidden('twin') && twin?.data.verdict !== 'better') fail(twin ?? rule, 'the network twin did not show it better, so a person had to decide.');
    if (limits) {
      const l = limits.data.inForce;
      if (canon(l) !== canon(limits.data.applied)) fail(limits, 'the limits applied are not the ones in force.');
      if (limits.data.setAt == null || limits.data.setAt > d.at) fail(limits, 'they were not set before the action.');
      const inr = money?.data.doneInr;
      if (money && inr > l.perActionInr) fail(money, `${rs(inr)} is over the limit of ${rs(l.perActionInr)} for one action.`);
      if (spent) {
        const s = spent.data;
        if (s.items.length !== s.actions || Math.abs(s.items.reduce((a, x) => a + x.inr, 0) - s.inr) > 0.005) fail(spent, 'its items do not add up to its total.');
        if (s.items.some((x) => x.at <= d.at - DAY || x.at >= d.at)) fail(spent, 'an item is outside the 24 hours before.');
        if (s.actions + 1 > l.perDay) fail(spent, `with ${s.actions} done already, it is over the limit of ${l.perDay} actions in 24 hours.`);
        if (money && inr > 0 && s.inr + inr > l.perDayInr + 0.005) fail(spent, `with ${rs(s.inr)} already, it is over the limit of ${rs(l.perDayInr)} in 24 hours.`);
      }
    }
  } else if (decision && (decision.data.by !== 'a person' || decision.data.decision !== 'approved' || decision.data.at > d.at)) fail(decision, 'no person had approved it before it was done.');
}

// ---- what it comes to ----
const out = r.lines.filter((l) => l?.data === undefined).length;
if (about) console.log(`${safe(about.data.actionName)}: ${safe(about.data.reference)}. ${safe(about.data.agent)}, ${safe(about.data.job)}. ${about.data.simulated ? 'PRACTICE DATA: simulated.' : 'Live workspace.'}`);
if (done) console.log(`Done ${utc(done.data.at)}, ${done.data.alone ? 'alone, within limits' : 'after a person approved it'}.`);
if (prop && about?.data.state !== 'done') console.log(`Not carried out: ${safe(about?.data.state)}.`);
if (limits && done?.data.alone) console.log(`Limits in force: ${limits.data.inForce.perDay} actions, ${rs(limits.data.inForce.perActionInr)} for one, ${rs(limits.data.inForce.perDayInr)} in 24 hours. Money: ${rs(money?.data.doneInr)}.`);
if (done?.data.alone && (!limits || !money || !spent)) console.log('The limits or the amounts are left out of this copy, so this script cannot check that it was inside them. The full copy has the same digest.');
for (const c of checks) for (const f of c.data.faults) console.log(`The Checker found: ${safe(f.why)}`);
console.log(`${r.lines.length} lines, ${out} left out of this copy. ${sealedN} records match a sealed history, ${unsealedN} came after its last seal, ${outsideN} are in no sealed history.`);
const sent = process.argv[3]?.trim().toLowerCase();
if (sent && sent !== r.digest) bad.push('The digest is not the one you were sent: this is another file, or it was rebuilt.');
console.log(`Digest ${safe(r.digest)}${sent ? (sent === r.digest ? ' (the one you were sent)' : '') : '. Compare it with the one you were sent separately.'}`);
if (bad.length) {
  for (const b of [...new Set(bad)]) console.log(`BROKEN  ${b}`);
  console.log('FAILED: do not rely on this receipt.');
  process.exit(1);
}
console.log(sent ? 'PASSED: the receipt is whole, its lines fit together, and it is the one you were sent.' : 'PASSED: the receipt is whole and its lines fit together. Whoever made it could rebuild it, so compare the digest.');
console.log('It does not prove that the facts were true, that nothing was left unsaid, that the decision was good, or who made the file.');
