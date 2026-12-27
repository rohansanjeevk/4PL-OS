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
//      given, the Checker clear, the mode, the day's total, a person's approval before the act, and the records it wrote;
//   6. a receipt of version 2 is for a carrier booking or an ops room move (#1451). It also says which limit allowed the step, and
//      every limit is worked out again here from the other lines: for a move, one move, one plan and the ceiling for 24 hours;
//   7. the limit all agents share (#1459), for any step that spends: what each had spent must add up, the agent's own part must be
//      the one given for it, and a step done alone must fit. A receipt made before there was such a limit has no line for it.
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
  earned: 'whether it had earned acting alone', limits: 'the limits in force', spent: 'already done alone in the 24 hours before', money: 'the money', options: 'the carriers it chose from', together: 'what counted against the limit for one plan', shared: 'the limit all agents share', allowed: 'which limit allowed it', decision: 'who decided', people: 'names',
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
if (r?.kind !== '4pl-os/receipt' || (r.version !== 1 && r.version !== 2) || !Array.isArray(r.lines) || !r.lines.length) {
  console.error('Not a 4PL OS receipt that this script can read.');
  process.exit(1);
}

const bad = [];
const notes = [];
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
const [rule, prop, mode, earned, limits, spent, money, decision, done, options, together, allowed] = ['rule', 'proposal', 'mode', 'earned', 'limits', 'spent', 'money', 'decision', 'done', 'options', 'together', 'allowed'].map(one);
const shared = one('shared');
// what the limits of version 2 are called, in the order they are given. The version is not in the digest, but `what` is
const LIMITS = { booking: [['perBookingInr', 'for one booking'], ['perDayInr', 'in 24 hours']], move: [['perActionInr', 'for one move'], ['perIncidentInr', 'for one plan'], ['perDayInr', 'in 24 hours']] };
const what = about?.data.what;
if (about && (r.version === 2) !== Object.hasOwn(LIMITS, what ?? '')) fail(about, 'the version of the file does not fit what it is about.');
const own = r.version === 2 && Object.hasOwn(LIMITS, what ?? '') ? LIMITS[what] : null;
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
  // a person may pick another carrier from a booking's shortlist, at its price
  if (money && money.data.doneInr !== money.data.proposedInr && !(what === 'booking' && !d.alone)) fail(money, `${rs(money.data.doneInr)} was spent, and ${rs(money.data.proposedInr)} was proposed.`);
  for (const l of all('effect')) {
    const e = r.lines[r.lines.indexOf(l) + 1]?.data?.event;
    if (e?.type === 'INVOICE_APPROVED' && prop && e.invoiceId !== prop.data.target.id) fail(l, 'it approves another invoice than the one proposed.');
    if (rule && !rule.data.writes.includes(l.data.type)) fail(l, 'this kind of record is not one the action may write.');
  }
  if (d.alone) {
    if (decision && decision.data.by !== 'nobody') fail(decision, 'it says a person decided, and the action was done alone.');
    if (rule && (!rule.data.mayGoAlone || (rule.data.contacts !== 'none' && !(what === 'booking' && rule.data.contacts === 'carrier')))) fail(rule, 'this action always needs a person, and it was done alone.');
    if (mode && (mode.data.mode !== 'alone' || mode.data.stopped)) fail(mode, 'it was not set to act alone.');
    if (earned && !earned.data.earned) fail(earned, 'it had not earned acting alone.');
    const last = [...checks].filter((c) => c.data.by !== 'ai').pop();
    for (const c of new Set([...(last ? [last] : []), ...checks.filter((c) => c.data.by === 'ai')])) if (c.data.faults.length) fail(c, 'the Checker had found a fault, so a person had to decide.');
    const twin = one('twin');
    const lost = what === 'booking' && twin?.data.verdict === 'not kept';
    if (lost) notes.push('NOTE    The twin result this booking went ahead on is not in the receipt, so it cannot be checked.');
    if (rule?.data.triedInTwinFirst && !hidden('twin') && !lost && twin?.data.verdict !== 'better') fail(twin ?? rule, 'the network twin did not show it better, so a person had to decide.');
    if (limits) {
      const l = limits.data.inForce;
      if (canon(l) !== canon(limits.data.applied)) fail(limits, 'the limits applied are not the ones in force.');
      if (limits.data.setAt == null || limits.data.setAt > d.at) fail(limits, 'they were not set before the action.');
      const inr = money?.data.doneInr;
      if (!own && money && inr > l.perActionInr) fail(money, `${rs(inr)} is over the limit of ${rs(l.perActionInr)} for one action.`);
      if (spent) {
        const s = spent.data;
        if (own && s.inr == null) fail(spent, 'the day’s total is not known, so nothing could be done alone.');
        if (s.items.length !== s.actions || Math.abs(s.items.reduce((a, x) => a + x.inr, 0) - s.inr) > 0.005) fail(spent, 'its items do not add up to its total.');
        if (s.items.some((x) => x.at <= d.at - DAY || x.at >= d.at)) fail(spent, 'an item is outside the 24 hours before.');
        if (!own && s.actions + 1 > l.perDay) fail(spent, `with ${s.actions} done already, it is over the limit of ${l.perDay} actions in 24 hours.`);
        if (!own && money && inr > 0 && s.inr + inr > l.perDayInr + 0.005) fail(spent, `with ${rs(s.inr)} already, it is over the limit of ${rs(l.perDayInr)} in 24 hours.`);
      }
    }
  } else if (decision && (decision.data.by !== 'a person' || decision.data.decision !== 'approved' || decision.data.at > d.at)) fail(decision, 'no person had approved it before it was done.');
}

// ---- 6: a booking or a move, against each of its limits ----
if (own) {
  const cost = money?.data.doneInr ?? money?.data.proposedInr;
  const alone = !!done?.data.alone;
  const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 0.005;
  for (const [kind, l] of Object.entries({ allowed, spent, earned, ...(what === 'move' ? { together } : { options }) })) if (!l && !hidden(kind)) bad.push(`The receipt has no line for ${NAME[kind]}.`);
  if (mode && done && mode.data.at !== done.data.at) fail(mode, 'it is from another moment than the act.');
  if (limits) {
    const f = limits.data.inForce;
    const isOn = own.every(([k]) => f[k] > 0) && (what !== 'move' || f.level === 2);
    if (own.some(([k]) => typeof f[k] !== 'number')) fail(limits, 'one of the limits is missing.');
    if (mode && (mode.data.mode === 'alone') !== isOn) fail(mode, 'it does not fit the limits in force.');
    if (allowed && allowed.data.on !== isOn) fail(allowed, 'it does not say truly whether acting alone was on.');
  }
  if (spent && mode && !alone) {
    const s = spent.data;
    if (s.inr != null && (s.items.length !== s.actions || !near(s.items.reduce((a, x) => a + x.inr, 0), s.inr))) fail(spent, 'its items do not add up to its total.');
    if (s.items.some((x) => x.at <= mode.data.at - DAY || x.at >= mode.data.at)) fail(spent, 'an item is outside the 24 hours before.');
  }
  const parts = together?.data;
  if (together) {
    const mine = parts.moves.filter((m) => m.moveId === prop?.data.move?.id);
    if (prop && (mine.length !== 1 || parts.planId !== prop.data.move.planId)) fail(together, 'this move is not in it.');
    if (!near(parts.moves.reduce((a, m) => a + m.inr, 0), parts.inr)) fail(together, 'its moves do not add up to its total.');
    if (money && mine[0] && !near(mine[0].inr, cost)) fail(together, 'it gives another amount for this move than the line for the money.');
    if (!alone && parts.moves.length !== 1) fail(together, 'it was not ordered alone, so nothing was ordered alone with it.');
  }
  const share = what === 'move' ? parts?.inr : cost;
  const comes = { perBookingInr: cost, perActionInr: cost, perIncidentInr: share, perDayInr: spent && share != null && spent.data.inr != null ? spent.data.inr + share : undefined, sharedInr: shared?.data.comesTo ?? undefined };
  if (allowed) {
    const d = allowed.data;
    if (d.by !== (alone ? 'limits' : decision?.data.by === 'a person' ? 'a person' : 'nobody') && (alone || decision)) fail(allowed, 'it does not fit who decided.');
    if (shared?.data.perDayInr != null) own.push(['sharedInr', 'for all agents in 24 hours']);
    if (d.tests.map((t) => t.limit).join() !== own.map(([k]) => k).join()) fail(allowed, 'it does not go through every limit.');
    for (const t of d.tests) {
      const name = own.find(([k]) => k === t.limit)?.[1] ?? safe(t.limit);
      const most = t.limit === 'sharedInr' ? shared?.data.perDayInr : limits?.data.inForce[t.limit];
      if (most !== undefined && t.most !== most) fail(allowed, `it gives ${rs(t.most)} as the limit ${name}, and ${rs(most)} was in force.`);
      if (comes[t.limit] !== undefined && !near(t.inr, comes[t.limit])) fail(allowed, `it says the step came to ${rs(t.inr)} ${name}, and the other lines come to ${rs(comes[t.limit])}.`);
      if (t.ok !== ((d.on || t.limit === 'sharedInr') && typeof t.inr === 'number' && t.inr <= t.most)) fail(allowed, `it does not say truly whether the step was inside the limit ${name}.`);
      if (alone && !t.ok) fail(allowed, `${rs(t.inr)} is over the limit of ${rs(t.most)} ${name}, so a person had to decide.`);
    }
  }
  // the limits themselves, so that the lines above cannot vouch for each other
  if (alone && limits) for (const [k, name] of own) if (k !== 'sharedInr' && comes[k] !== undefined && !(comes[k] <= limits.data.inForce[k])) fail(k === 'perDayInr' ? (spent ?? limits) : k === 'perIncidentInr' ? together : money, `${rs(comes[k])} is over the limit of ${rs(limits.data.inForce[k])} ${name}.`);
  if (alone && what === 'move' && money && !(money.data.avoidedInr >= cost)) fail(money, 'it cost more than it was expected to avoid, so a person had to decide.');
  // the records it wrote say the same
  const recs = new Map();
  for (const l of all('effect')) {
    const e = r.lines[r.lines.indexOf(l) + 1]?.data?.event;
    if (e) recs.set(e.type, [...(recs.get(e.type) ?? []), { l: r.lines[r.lines.indexOf(l) + 1], e }]);
  }
  const need = done && !hidden('event') ? (what === 'move' ? ['MITIGATION', 'OPS_PLAN_DECIDED', ...(alone ? ['OPS_ACTED_ALONE'] : [])] : ['AGENT_BOOKING_MADE', 'TENDER_SENT', ...(alone ? [] : ['AGENT_BOOKING_DECIDED'])]) : [];
  for (const t of need) if (!recs.has(t)) fail(done, `the record ${t} that such a step writes is missing.`);
  const says = (type, tests) => {
    for (const { l, e } of recs.get(type) ?? []) for (const [ok, why] of tests(e)) if (!ok) fail(l, why);
  };
  const applied = limits?.data.applied;
  const move = prop?.data.move;
  says('MITIGATION', (e) => [
    [!move || (e.planId === move.planId && e.kind === prop.data.action && e.legSeq === move.legSeq && e.shipmentId === prop.data.target.id), 'it orders another move than the one proposed.'],
    [!money || near(e.costInr, cost), `it cost ${rs(e.costInr)}, and the line for the money says ${rs(cost)}.`],
    [(e.actor === 'system') === alone, 'it does not fit who the receipt says decided.'],
  ]);
  says('OPS_PLAN_DECIDED', (e) => [[!move || (e.planId === move.planId && e.approved?.includes(move.id)), 'it does not approve this move.'], [e.auto === alone, 'it does not fit who the receipt says decided.']]);
  says('OPS_ACTED_ALONE', (e) => [
    [!move || (e.planId === move.planId && e.approved?.includes(move.id)), 'it is about other moves.'],
    [!together || [...(e.approved ?? [])].sort().join() === parts.moves.map((m) => m.moveId).sort().join(), 'it lists other moves than the ones ordered alone together.'],
    [!limits || (canon(e.limits) === canon(applied) && (e.limitsSetAt ?? null) === (limits.data.setAt ?? null)), 'it was ordered under other limits than the receipt gives.'],
  ]);
  const legs = options?.data.legs ?? [];
  says('AGENT_BOOKING_DECIDED', (e) => [[!prop || (e.proposalId === prop.data.id && e.decision === 'approved' && e.actor !== 'system'), 'it is not a person’s approval of this booking.']]);
  says('AGENT_BOOKING_MADE', (e) => [
    [!prop || (e.proposalId === prop.data.id && e.loadId === prop.data.target.id), 'it makes another booking than the one proposed.'],
    [e.alone === alone && (e.actor === 'system') === alone, 'it does not fit who the receipt says decided.'],
    [!money || (near(e.costInr, cost) && near(e.legs.reduce((a, l) => a + l.rateInr, 0), cost)), `it cost ${rs(e.costInr)}, and the line for the money says ${rs(cost)}.`],
    [!limits || (canon(e.limits) === canon(applied) && (e.limitsSetAt ?? null) === (limits.data.setAt ?? null)), 'it was made under other limits than the receipt gives.'],
    [!options || (e.legs.length === legs.length && e.legs.every((l) => legs.some((g) => g.legSeq === l.legSeq && g.chosen === l.partyId && g.options.some((o) => o.partyId === l.partyId && near(o.rateInr, l.rateInr))))), 'it books other carriers or prices than the ones on the shortlist.'],
  ]);
  const made = recs.get('AGENT_BOOKING_MADE')?.[0]?.e;
  says('TENDER_SENT', (e) => [[!made || made.legs.some((l) => l.tenderId === e.tender?.id && l.partyId === e.tender.partyId && near(l.rateInr, e.tender.rateInr)), 'it asks another carrier, or at another price, than the booking says.']]);
  if (alone && options) for (const g of legs) {
    const o = g.options.find((x) => x.partyId === g.chosen);
    if (!o || o.rank !== 1 || o.kind !== 'contract' || !o.complete || o.estimate) fail(options, `leg ${safe(g.legSeq)} was not booked with the first carrier at a complete contract price, so a person had to decide.`);
  }
  if (!alone && money && what === 'booking' && options && done && !near(legs.reduce((a, g) => a + (g.options.find((o) => o.partyId === g.chosen)?.rateInr ?? NaN), 0), cost)) fail(money, 'it is not what the chosen carriers charge.');
}

// ---- 7: the limit all agents share ----
if (shared?.data.perDayInr != null) {
  const s = shared.data;
  const near = (a, b) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= 0.005;
  const known = s.parts.every((p) => typeof p.inr === 'number');
  const step = what === 'move' ? together?.data.inr : money ? (money.data.doneInr ?? money.data.proposedInr) : undefined;
  if (known ? !near(s.parts.reduce((a, p) => a + p.inr, 0), s.spentInr) : s.spentInr !== null) fail(shared, 'what the agents had spent does not add up to its total.');
  if (step !== undefined && !near(s.stepInr, step)) fail(shared, `it counts ${rs(s.stepInr)} for this step, and the other lines come to ${rs(step)}.`);
  if (s.spentInr !== null ? !near(s.spentInr + s.stepInr, s.comesTo) : s.comesTo !== null) fail(shared, 'the step and what was spent before it do not add up.');
  const mine = s.parts.filter((p) => p.id === about?.data.duty);
  if (about && spent && (mine.length > 1 || (spent.data.inr === null ? mine[0]?.inr !== null : !near(mine[0]?.inr ?? 0, spent.data.inr)))) fail(shared, 'it gives another amount for this agent than the line for the 24 hours before.');
  if (mode && s.from !== mode.data.at - DAY) fail(shared, 'it is about other hours than the 24 before the act.');
  if (s.ok !== (s.perDayInr > 0 && typeof s.comesTo === 'number' && s.comesTo <= s.perDayInr)) fail(shared, 'it does not say truly whether the step was inside the limit.');
  if (done?.data.alone && !(s.perDayInr > 0 && s.comesTo !== null && s.comesTo <= s.perDayInr)) fail(shared, `${rs(s.comesTo)} is over the ${rs(s.perDayInr)} all agents may spend alone in 24 hours, so a person had to decide.`);
  if (done?.data.alone && !(s.setAt <= done.data.at)) fail(shared, 'the limit was not set before the action.');
} else if (done?.data.alone && !hidden('shared') && money && (money.data.doneInr ?? 0) > 0) notes.push('NOTE    This went ahead before there was one limit for all agents together, so none is checked here.');

// ---- what it comes to ----
const out = r.lines.filter((l) => l?.data === undefined).length;
if (about) console.log(`${safe(about.data.actionName)}: ${safe(about.data.reference)}. ${safe(about.data.agent)}, ${safe(about.data.job)}. ${about.data.simulated ? 'PRACTICE DATA: simulated.' : 'Live workspace.'}`);
if (done) console.log(`Done ${utc(done.data.at)}, ${done.data.alone ? 'alone, within limits' : 'after a person approved it'}.`);
if (prop && about?.data.state !== 'done') console.log(`Not carried out: ${safe(about?.data.state)}.`);
for (const n of notes) console.log(n);
if (own && allowed) {
  for (const t of allowed.data.tests) console.log(`${rs(t.inr)} against ${rs(t.most)} ${own.find(([k]) => k === t.limit)?.[1] ?? safe(t.limit)}: ${t.ok ? 'inside' : allowed.data.on ? 'over' : 'acting alone was off'}.`);
  console.log(allowed.data.by === 'limits' ? 'Allowed by the limits.' : allowed.data.by === 'a person' ? 'Decided by a person, not by the limits.' : 'It waits for a person.');
} else if (own) console.log('The limits are left out of this copy, so this script cannot check that it was inside them. The full copy has the same digest.');
if (!own && shared?.data.perDayInr != null) console.log(`${rs(shared.data.comesTo)} against ${rs(shared.data.perDayInr)} for all agents in 24 hours: ${shared.data.ok ? 'inside' : 'over'}.`);
if (!own && limits && done?.data.alone) console.log(`Limits in force: ${limits.data.inForce.perDay} actions, ${rs(limits.data.inForce.perActionInr)} for one, ${rs(limits.data.inForce.perDayInr)} in 24 hours. Money: ${rs(money?.data.doneInr)}.`);
if (!own && done?.data.alone && (!limits || !money || !spent)) console.log('The limits or the amounts are left out of this copy, so this script cannot check that it was inside them. The full copy has the same digest.');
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
