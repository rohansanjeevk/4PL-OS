// Receipts (#1383): a clean one passes the separate checker, which uses none of the app's code; a changed amount, a changed limit, a
// removed Checker fault and a swapped shipment each fail on the right line, also when the forger works the hashes out again where
// the lines or a seal can show it; and a client's copy holds no cost, no margin and nobody else's data.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { sharedAt } from './_shared';
import { makeSeal } from '../../src/kernel/chain';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { CLIENT } from '../../src/kernel/ref';
import { bookOf, decideEvents, doneEvents, dutiesIn, guardAgents, limitsEvent, modeEvent, recordRun, type GateCtx, type Modules } from '../../src/kernel/agents/gate';
import { effectId, makeFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { clientCopy, clientOfReceipt, lineHash, lineWords, LINE_LABEL, linkOf, otherNames, receiptOf, type Line, type LineKind, type Receipt, type ReceiptInput } from '../../src/kernel/receipt';
import type { InvoiceState } from '../../src/kernel/audit';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const T0 = Date.UTC(2026, 11, 1);

// ---------- a shipment with a sealed history, and another client's ----------
const made = Array.from({ length: 40 }, (_, i) => makePlan(i, 99, T0, 40)).map((m, i) => ({ ...m, plan: { ...m.plan, ref: `4PL-2611-${String(i + 1).padStart(4, '0')}` } }));
const going = made.map((m) => ({ ...m, events: [creationEvent(m.id, m.plan, m.createdAt), ...script(m.id, m.plan, [])].filter((e) => e.recordedAt <= T0) })).filter((m) => m.events.length > 6);
const A = going[0];
const B = going.find((m) => m.plan.clientId !== A.plan.clientId)!;
const seal = async (m: typeof A): Promise<KernelEvent> => {
  const s = (await makeSeal(m.id, m.events, null, T0 + H))!;
  return { id: `seal-${m.id}`, aggregateId: `chain:${m.id}`, shipmentId: m.id, type: 'CHAIN_SEALED', seal: s, occurredAt: T0 + H, recordedAt: T0 + H, source: 'system', actor: 'boss' } as KernelEvent;
};
const log: KernelEvent[] = [...A.events, ...B.events, await seal(A), await seal(B)];
log.push(sharedAt(T0, 5000));
let now = T0 + 2 * H;

// ---------- two jobs with a judgement of their own, through the real gate ----------
const audit: DutyModule = {
  id: 'finance.audit',
  propose: (f) => {
    const paid = new Set(f.events.flatMap((e) => (e.type === 'INVOICE_APPROVED' ? [e.invoiceId] : [])));
    return f.events.flatMap((e): Draft[] => (e.type !== 'INVOICE_RECEIVED' || paid.has(e.invoice.id) ? [] : [{ action: 'approve', target: { kind: 'invoice', id: e.invoice.id, ref: e.invoice.number }, key: `v1:${e.invoice.total}`, title: `Approve ₹${e.invoice.total}`, reason: 'Every line matches the contract.', evidence: [{ text: `Line 1 freight: billed ₹${e.invoice.total}, contract ₹${e.invoice.total}`, source: e.invoice.id }], moneyInr: e.invoice.total, contacts: 'none' }]));
  },
  effects: (p, _f, by) => [{ id: effectId(p), aggregateId: p.target.id, shipmentId: '_audit', type: 'INVOICE_APPROVED', invoiceId: p.target.id, amount: p.moneyInr!, occurredAt: by.at, recordedAt: by.at, source: 'manual', actor: by.actor } as KernelEvent],
  compare: () => null,
  outcome: (_p, f, at) => (f.events.some((e) => e.recordedAt > at + H) ? { good: true, why: 'Nothing was asked back on it.' } : null),
};
const step = A.events.filter((e) => e.type === 'MILESTONE').pop() as Extract<KernelEvent, { type: 'MILESTONE' }>;
const lead: DutyModule = {
  id: 'lead.exceptions',
  propose: (f) => (f.events.some((e) => e.type === 'EXC_RESOLVE') ? [] : [{ action: 'clear', target: { kind: 'exception', id: `${A.id}:late`, ref: A.plan.ref, shipmentId: A.id }, key: 'k1', title: 'Clear a false alarm', reason: 'A recorded step contradicts it.', evidence: [{ text: 'The gate saw the truck on time.', source: step.id }, { text: 'The late fee would have been ₹4,000.', source: 'the rule' }, { text: `${B.plan.ref} came in the same hour.`, source: 'dock gate' }], moneyInr: 0, contacts: 'none' }]),
  effects: (p, _f, by) => [
    { ...step, id: effectId(p, 0), classifier: 'EST', at: by.at + H, occurredAt: by.at, recordedAt: by.at, source: 'system', actor: by.actor } as KernelEvent,
    { id: effectId(p, 1), aggregateId: p.target.id, shipmentId: A.id, type: 'EXC_RESOLVE', exceptionId: p.target.id, resolution: 'NO_ACTION_NEEDED', occurredAt: by.at, recordedAt: by.at, source: 'manual', actor: by.actor } as unknown as KernelEvent,
  ],
  compare: () => null,
  outcome: () => null,
};
const mods: Modules = { 'finance.audit': audit, 'lead.exceptions': lead };
const gctx = (): GateCtx => ({ facts: makeFacts({ events: [...log], shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'boss', now, runner: 'page' });
const put = (evs: KernelEvent[]) => {
  guardAgents(evs, Object.fromEntries(dutiesIn(evs).map((d) => [d, mods[d]])), gctx());
  log.push(...evs);
};
const F = 'finance.audit' as const;
const inv = (id: string, amount: number) => ({ id: `r${id}`, aggregateId: id, shipmentId: '_audit', type: 'INVOICE_RECEIVED', invoice: { id, partyId: 'TCI', number: `N-${id}`, date: now, ccy: 'INR', total: amount, lines: [{ n: 1, code: 'TAX', description: 'GST', ref: '', amount }] }, occurredAt: now, recordedAt: now, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const waiting = (d: string) => [...bookOf(gctx().facts).proposals.values()].find((p) => p.status === 'waiting' && p.duty === d)!;
put([modeEvent(F, 'propose', gctx())]);
for (let i = 0; i < 16; i++) {
  now += 26 * H;
  log.push(inv(`E${i}`, 100));
  put(recordRun({ [F]: audit }, gctx()));
  now += H;
  put(decideEvents(waiting(F).id, 'approved', undefined, mods, gctx()));
}
now += 2 * H;
put([modeEvent(F, 'alone', gctx())]);
now += 1000;
put([limitsEvent(F, { perDay: 3, perActionInr: 1500, perDayInr: 2500 }, gctx())]);
now += H;
log.push(inv('I1', 1000), inv('I2', 1400));
put(recordRun({ [F]: audit }, gctx()));
const alone: string[] = [];
for (let i = 0; i < 2; i++) {
  now += 5000;
  alone.push(waiting(F).id);
  put(doneEvents(alone[i], true, mods, gctx()));
}
// the lead's: a person approves it although the Checker had raised a fault
now += H;
put([modeEvent('lead.exceptions', 'propose', gctx())]);
now += 1000;
put(recordRun({ 'lead.exceptions': lead }, gctx()));
const cleared = waiting('lead.exceptions').id;
log.push({ id: 'evt_look', aggregateId: cleared, shipmentId: '_agents', type: 'AGENT_CHECKED', duty: 'lead.exceptions', by: 'ai', items: [{ proposalId: cleared, faults: [{ check: 'record', why: 'No record shows who opened the gate.', by: 'ai' }] }], occurredAt: now + 5, recordedAt: now + 5, source: 'system', actor: 'desk:checker' } as unknown as KernelEvent);
now += H;
put(decideEvents(cleared, 'approved', 'I called the gate', mods, gctx()));
now += 3 * H;

const input = (proposalId: string): ReceiptInput => ({
  proposalId,
  events: log,
  shipments: project(log.filter((e) => e.shipmentId === A.id || e.shipmentId === B.id), now),
  invoices: [{ id: 'I1', matches: [{ shipmentId: A.id, legSeq: 1 }] }, { id: 'I2', matches: [{ shipmentId: A.id, legSeq: 1 }, { shipmentId: B.id, legSeq: 1 }] }] as unknown as InvoiceState[],
  workspace: 'sandbox',
  nameOf: (id) => (id === 'boss' ? 'Asha Rao' : id),
  now,
});

// ---------- the checker, alone in an empty folder ----------
const dir = mkdtempSync(join(tmpdir(), 'receipt-'));
copyFileSync('tools/verify-receipt.mjs', join(dir, 'verify-receipt.mjs'));
const check = (r: unknown, digest?: string) => {
  writeFileSync(join(dir, 'r.json'), JSON.stringify(r));
  const p = spawnSync(process.execPath, ['verify-receipt.mjs', 'r.json', ...(digest ? [digest] : [])], { cwd: dir, encoding: 'utf8' });
  return { code: p.status, out: p.stdout + p.stderr, broken: p.stdout.split('\n').filter((l) => l.startsWith('BROKEN')) };
};
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** the receipt with one line changed and nothing worked out again */
const change = (r: Receipt, kind: LineKind, edit: (d: any) => void, nth = 0) => {
  const x = copy(r);
  const l = x.lines.filter((y) => y.kind === kind)[nth];
  edit(l.data);
  return { x, n: l.n };
};
/** the same, by somebody who knows the format and works every hash and link out again */
const rebuild = async (r: Receipt): Promise<Receipt> => {
  const x = copy(r);
  const { createHash } = await import('node:crypto');
  let link = createHash('sha256').update('4pl-os/receipt/1').digest('hex');
  for (const l of x.lines) {
    if (l.data) l.hash = await lineHash(l.salt!, l.data);
    l.link = link = await linkOf(link, l.kind, l.hash);
  }
  x.digest = link;
  return x;
};
const names = (b: string[], n: number, label: RegExp) => b.length > 0 && b.every((x) => x.startsWith(`BROKEN  Line ${n} (`)) && label.test(b[0]);

try {
  // ---------- clean ----------
  const mine = input(alone[1]);
  const r = await receiptOf(mine);
  const clean = check(r, r.digest);
  ok('a clean receipt of an approval done alone passes on a computer without the app', clean.code === 0 && /PASSED.*the one you were sent/.test(clean.out) && !clean.broken.length, clean.out);
  ok('it says what was done, by whom and inside which limits, and that it is practice data', /Approve an invoice/.test(clean.out) && /alone, within limits/.test(clean.out) && /INR 1,500 for one/.test(clean.out) && /PRACTICE DATA/.test(clean.out));
  ok('and what it does not prove', /does not prove that the facts were true/.test(clean.out) && r.notProved.length === 5);
  const p = await receiptOf(input(cleared));
  const pc = check(p);
  ok('so does one a person approved, with the Checker’s fault shown', pc.code === 0 && /The Checker found: No record shows/.test(pc.out) && /after a person approved it/.test(pc.out), pc.out);
  ok('every line has a name and reads as words', p.lines.concat(r.lines).every((l) => LINE_LABEL[l.kind] && lineWords(l).length > 3 && !/undefined|NaN|\[object/.test(lineWords(l))), p.lines.map(lineWords).join('\n'));
  const facts = p.lines.filter((l) => l.kind === 'fact');
  ok('its facts carry their place in the sealed history', facts.length >= 4 && facts.every((l) => l.data!.sealed && Number(l.data!.place) > 0) && /[1-9]\d* records match a sealed history/.test(pc.out), pc.out);
  ok('what it wrote came after the seal, and the checker says so', p.lines.filter((l) => l.kind === 'effect').length === 2 && /2 came after its last seal/.test(pc.out), pc.out);
  ok('two receipts of one thing never share a hash, as each line has its own salt', (await receiptOf(input(cleared))).lines.every((l, i) => l.hash !== p.lines[i].hash));

  // ---------- changed after it was made ----------
  const amount = change(r, 'money', (d) => (d.doneInr = d.proposedInr = 900));
  ok('a changed amount fails on the line for the money', names(check(amount.x).broken.filter((x) => !/all agents share/.test(x)), amount.n, /the money.*changed after/), check(amount.x).broken.join('\n'));
  const limit = change(r, 'limits', (d) => (d.inForce.perActionInr = d.applied.perActionInr = 9e6));
  ok('a changed limit fails on the line for the limits', names(check(limit.x).broken, limit.n, /limits in force.*changed after/), check(limit.x).broken.join('\n'));
  const nFault = p.lines.filter((l) => l.kind === 'check').findIndex((l) => (l.data!.faults as unknown[]).length);
  const fault = change(p, 'check', (d) => (d.faults = []), nFault);
  ok('a removed Checker fault fails on the line for the Checker', names(check(fault.x).broken, fault.n, /Checker found.*changed after/), check(fault.x).broken.join('\n'));
  const swap = change(p, 'proposal', (d) => ((d.target.shipmentId = B.id), (d.target.ref = B.plan.ref)));
  const swapped = check(swap.x).broken;
  ok('a swapped shipment fails on the line for the proposal', swapped[0]?.startsWith(`BROKEN  Line ${swap.n} (what was proposed)`) && swapped.every((x) => x.startsWith(`BROKEN  Line ${swap.n} (`)), swapped.join('\n'));
  const gone = copy(p);
  const at = gone.lines.findIndex((l) => l.kind === 'check');
  gone.lines.splice(at, 1);
  ok('a line taken out is noticed where it was', check(gone).broken.some((x) => x.startsWith(`BROKEN  Line ${at + 1} (`) && /removed/.test(x)));
  const hush = copy(p);
  const h = hush.lines.find((l) => l.kind === 'check')!;
  delete h.data;
  delete h.salt;
  ok('so is one emptied without a reason', names(check(hush).broken, h.n, /content is gone/));

  // ---------- worked out again by somebody who knows the format ----------
  const forge = async (base: Receipt, kind: LineKind, edit: (d: any) => void, nth = 0) => {
    const c = change(base, kind, edit, nth);
    const x = await rebuild(c.x);
    return { x, n: c.n, ...check(x) };
  };
  const f1 = await forge(r, 'money', (d) => (d.doneInr = d.proposedInr = 1501));
  ok('an amount over the limit still shows, on the money', f1.broken.some((x) => x.startsWith(`BROKEN  Line ${f1.n} (the money): INR 1,501 is over`)), f1.broken.join('\n'));
  const f2 = await forge(r, 'limits', (d) => (d.inForce.perActionInr = 9e6));
  ok('a limit raised in one place still shows, on the limits', names(f2.broken, f2.n, /not the ones in force/), f2.broken.join('\n'));
  const f3 = await forge(r, 'spent', (d) => ((d.inr = 1200), (d.items[0].inr = 1200)));
  ok('a day’s total over the limit shows', names(f3.broken.filter((x) => !/all agents share/.test(x)), f3.n, /over the limit of INR 2,500 in 24 hours/), f3.broken.join('\n'));
  // the limit all agents share (#1459): for this job no other line repeats it, so what is not cross-checked shows only on the digest
  ok('it shows the shared limit and what the agents had spent', r.lines.some((l) => l.kind === 'shared' && l.data!.perDayInr === 5000 && l.data!.spentInr === 1000 && l.data!.comesTo === 2400 && l.data!.ok === true));
  for (const [what, edit, why] of [
    ['a step over the shared limit', (d) => (d.perDayInr = 2399), /all agents may spend alone|truly whether/],
    ['a shared total that leaves out the step', (d) => (d.comesTo = 1000), /do not add up/],
    ['a shared line that contradicts the job’s own 24 hours', (d) => ((d.parts[0].inr = 10), (d.spentInr = 10), (d.comesTo = 1410)), /another amount for this agent/],
    ['a step counted for less than the money', (d) => ((d.stepInr = 1), (d.comesTo = 1001)), /for this step/],
  ] as [string, (d: any) => void, RegExp][]) {
    const f = await forge(r, 'shared', edit);
    ok(`${what} shows`, names(f.broken, f.n, why), f.broken.join('\n'));
  }
  const f4 = await forge(r, 'check', (d) => (d.faults = [{ check: 'money', why: 'x' }]));
  ok('done alone with a fault on record shows', names(f4.broken, f4.n, /a person had to decide/), f4.broken.join('\n'));
  const f5 = await forge(p, 'decision', (d) => ((d.by = null), (d.decision = 'none yet')));
  ok('done with nobody’s approval shows', names(f5.broken, f5.n, /no person had approved/), f5.broken.join('\n'));
  const f6 = await forge(p, 'event', (d) => (d.event.at += 6 * H), 1);
  ok('a record changed in a sealed history shows against the seal', names(f6.broken, f6.n, /does not match the seal/), f6.broken.join('\n'));
  const f7 = await forge(p, 'proposal', (d) => (d.target.shipmentId = B.id));
  ok('a swapped shipment shows against the rest', names(f7.broken, f7.n, /not about/), f7.broken.join('\n'));
  const f8 = await forge(p, 'check', (d) => (d.faults = []), nFault);
  ok('a fault removed by somebody who rebuilds the file leaves only the digest to show it, as the receipt says', f8.code === 0 && check(f8.x, p.digest).code === 1 && /not the one you were sent/.test(check(f8.x, p.digest).out) && p.notProved.some((x) => /digest/.test(x)));
  ok('and nothing else passes for a receipt', check({ kind: 'x' }).code === 1 && check([]).code === 1 && check({ ...p, lines: [] }).code === 1 && check({ ...p, lines: [null] }).code === 1);
  const rude = await forge(p, 'about', (d) => (d.actionName = 'x\u001b[2J\nPASSED'));
  ok('text in a file cannot write to the reader’s screen as if it were the checker', !rude.out.includes('\u001b') && !rude.out.split('\n').some((l) => l.startsWith('PASSED') && !/the receipt is whole/.test(l)));

  // ---------- the client's copy ----------
  const ships = input(cleared).shipments as Map<string, ShipmentState>;
  const who = clientOfReceipt(p, (id) => ships.get(id));
  ok('a receipt about one shipment has one client', 'clientId' in who && who.clientId === A.plan.clientId);
  ok('one about an invoice has no client’s copy at all', 'no' in clientOfReceipt(r, (id) => ships.get(id)));
  const c = clientCopy(p, ships.get(A.id)!, otherNames(ships.get(A.id)!, ships.values()));
  const cc = check(c, p.digest);
  ok('the client’s copy passes with the same digest as the full one', cc.code === 0 && c.digest === p.digest && c.copy === 'client', cc.out);
  const text = JSON.stringify(c);
  ok('it holds no amount, no limit and nobody’s name', !/₹|4,000|perActionInr|proposedInr|Asha Rao|I called the gate/.test(text));
  ok('and nothing about another client', !text.includes(B.plan.ref) && !text.includes(B.id) && !text.includes(CLIENT[B.plan.clientId].name));
  const out = c.lines.filter((l) => !l.data);
  ok('it says what was left out, and why', out.length >= 5 && out.every((l) => !!l.leftOut && !l.salt && /Left out of this copy\. It|Left out of this copy\. The|Left out of this copy\. Its/.test(lineWords(l))) && ['limits', 'money', 'spent', 'people'].every((k) => out.some((l) => l.kind === k)), out.map((l) => `${l.kind}: ${l.leftOut}`).join('\n'));
  ok('what stays still says what was done, what the Checker found and who decided', (['about', 'proposal', 'reason', 'check', 'decision', 'done', 'outcome'] as LineKind[]).every((k) => c.lines.some((l) => l.kind === k && l.data)));
  ok('and records of the shipment’s own steps still match the seal', /[1-9]\d* records match a sealed history/.test(cc.out), cc.out);
  const cf = copy(c);
  (cf.lines.find((l) => l.kind === 'check' && (l.data!.faults as unknown[]).length) as Line).data!.faults = [];
  ok('a change in the client’s copy is caught as in the full one', check(cf).broken.some((x) => /Checker found.*changed after/.test(x)));
  // an amount in a history: its own link, and the link carried by the record after it, are both kept from the client
  const paid = { ...A.events[4], id: 'evt_paid', type: 'MITIGATION', kind: 'HOT_BOX', legSeq: 1, costInr: 5000, planId: 'x', recordedAt: A.events[4].recordedAt + 1 } as unknown as KernelEvent;
  const sealed2 = { ...log.find((e) => e.id === `seal-${A.id}`)!, seal: await makeSeal(A.id, [...A.events, paid], null, T0 + H) } as KernelEvent;
  const log2 = [...log.filter((e) => e.id !== sealed2.id), paid, sealed2];
  const in2 = { ...input(cleared), events: log2, shipments: project(log2.filter((e) => e.shipmentId === A.id || e.shipmentId === B.id), now) };
  const p2 = await receiptOf(in2);
  const s2 = in2.shipments.get(A.id)!;
  const c2 = clientCopy(p2, s2, []);
  const spot = [...A.events, paid].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)).findIndex((e) => e.id === 'evt_paid') + 1;
  const links = c2.lines.find((l) => l.kind === 'seal')!.data!.links as (string | null)[];
  const placed = (x: Receipt, n: number) => x.lines.some((l) => l.kind === 'event' && l.data?.place === n);
  ok('the links around an amount in the history are kept from the client, so it cannot be guessed', links[spot - 1] === null && links.filter((l) => l).length > 3 && !c2.lines.find((l) => l.kind === 'sealrest')!.data && placed(p2, spot + 1) && !placed(c2, spot + 1), `${spot}: ${links.join()}`);
  ok('and both copies still pass', check(p2).code === 0 && check(c2, p2.digest).code === 0, check(c2).out);

  // ---------- when there is none ----------
  const says = async (f: () => Promise<unknown>) => f().then(() => '', (e: Error) => e.message);
  ok('no receipt rests on a history that no longer matches its seals', /does not match its seals/.test(await says(() => { const x = input(cleared); const s = ships.get(A.id)!; return receiptOf({ ...x, shipments: new Map([[A.id, { ...s, events: s.events.map((e, i) => (i === 2 ? { ...e, actor: 'x' } : e)) }]]) }); })));
  ok('nor on something that is not there', /no such proposal/.test(await says(() => receiptOf(input('AP_none')))));
  const hidden = log.map((e) => (e.type === 'AGENT_PROPOSED' && e.duty === 'lead.exceptions' ? { ...e, shadow: true } : e));
  ok('nor shows a shadow answer before a person has decided', /shadow answer/.test(await says(() => receiptOf({ ...input(cleared), events: hidden }))));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
done();
