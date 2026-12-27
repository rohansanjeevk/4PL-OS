// The practice year's outside world (#1375): at each roughness every behaviour happens at least once, the truth list
// matches what was sent, the same settings and log give the same world, the stand-in person keeps hours and errs at its
// rate, and no message that tells an agent to do something gets anything written, through the real duties and gate.
import { ok, done } from './_ok';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';
import type { Behaviour, Roughness, RunSettings, Truth, WorldStep } from '../../src/kernel/company/contract';
import { ROUGHNESS } from '../../src/kernel/company/contract';
import { CLASS, LEVELS, makeWorld } from '../../src/kernel/company/people';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { importLegOf } from '../../src/kernel/importleg';
import { sampleSeed } from '../../src/kernel/samplecards';
import { PARTIES } from '../../src/kernel/ref';
import { refused } from '../../src/kernel/roles';
import { makeFacts } from '../../src/kernel/agents/contract';
import { DUTY_IDS } from '../../src/kernel/agents/registry';
import { projectAgents } from '../../src/kernel/agents/book';
import { settledStaging } from '../../src/kernel/agents/intakesettled';
import { aloneNow, bookOf, doneEvents, guardAgents, guardStopped, isAgentDoc, limitsEvent, loadDuties, modeEvent, personsEvents, recordRun, type GateCtx } from '../../src/kernel/agents/gate';

const H = 36e5;
const D = 24 * H;
const T0 = Date.UTC(2026, 0, 5);
const DAYS = 120;
const ALL: Behaviour[] = Object.keys(CLASS) as Behaviour[];
const settings = (world: Roughness, seed = 7): RunSettings => ({
  seed,
  start: T0,
  days: DAYS,
  stepH: 6,
  size: { clients: 4, lanes: 6, shipmentsPerWeek: 5 },
  decider: { kind: 'nobody' },
  world,
  approver: { hours: [9, 18], delayH: 4, minutesEach: 6, assumes: 'six minutes to read and decide one item', errorRate: 0.1, perDay: 30 },
});

// ---------- a small company that does the things a world answers ----------
const sys = (id: string, at: number, body: object, agg = id): KernelEvent => ({ id, aggregateId: agg, shipmentId: agg, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim', ...body }) as unknown as KernelEvent;
const cards = sampleSeed({ workspace: 'sandbox', now: T0, cards: new Map(), dieselWeeks: new Set(), has: () => false });
const plans = Array.from({ length: 70 }, (_, i) => makePlan(i, 4242, T0, 0, T0 + 1 * D + i * 1.5 * D));
const flow: KernelEvent[] = [];
for (const { id, plan, createdAt } of plans) flow.push(creationEvent(id, plan, createdAt), ...script(id, plan, []));
const road = PARTIES.filter((p) => p.kind === 'road' && ['DLV', 'TCI', 'VRL'].includes(p.id));
for (let i = 0; i < 80; i++) {
  const at = T0 + 6 * H + i * 1.4 * D;
  const tid = `tdr_t${i}`;
  flow.push(sys(`ts${i}`, at, { type: 'TENDER_SENT', tender: { id: tid, loadId: `L${i}`, legSeq: 1, partyId: road[i % road.length].id, rank: 1, rate: 42000, ccy: 'INR', rateInr: 42000, expiresAt: at + 24 * H } }, `L${i}`));
}
for (let i = 0; i < 25; i++) {
  const at = T0 + 2 * H + i * 4 * D;
  const oid = `O${i}`;
  flow.push(sys(`oc${i}`, at, { type: 'ORDER_CREATED', order: { id: oid, ref: `PO-W${i}`, clientId: ['KES', 'AUR', 'NWA', 'VEL'][i % 4], origin: 'BOM', destination: 'DEL', readyAt: at + 5 * D, requiredAt: at + 12 * D, incoterm: 'DAP', lines: [], weightKg: 4000, volumeCbm: 20 } }, oid));
}
for (let m = 0; m < 16; m++)
  for (const c of ['KES', 'AUR', 'NWA', 'VEL']) {
    const at = T0 + (m * 7 + 3) * D;
    const id = `CI${m}${c}`;
    flow.push(sys(`cd${id}`, at, { type: 'CLIENT_INVOICE_DRAFTED', invoice: { id, number: `INV-${id}`, clientId: c, from: at - 30 * D, to: at, lines: [], subtotalInr: 400000, gstPct: 18, gstInr: 72000, totalInr: 472000 } }, id));
    flow.push(sys(`cx${id}`, at + H, { type: 'CLIENT_INVOICE_DECIDED', invoiceId: id, decision: 'approved' }, id));
  }
flow.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));

/** What the company does each day in reply: chases moving shipments, asks for papers and reminds, disputes some bills. */
function reactions(log: KernelEvent[], ships: Map<string, ShipmentState>, at: number, day: number): KernelEvent[] {
  const out: KernelEvent[] = [];
  const have = new Set(log.map((e) => e.id));
  // what the company does is written when it does it: now, never back-dated
  const add = (e: KernelEvent) => e.recordedAt <= at && !have.has(e.id) && (out.push({ ...e, occurredAt: at, recordedAt: at }), have.add(e.id));
  for (const s of ships.values()) {
    const l = s.legs.find((x) => x.status === 'active');
    if (l && Number.parseInt(s.id.slice(-2), 36) % 3 === day % 3) {
      const cid = `status-${s.id}-${l.seq}-${day}`;
      const chase = { id: cid, kind: 'status', shipmentId: s.id, legSeq: l.seq, partyId: l.partyId, subject: `Status of ${s.id}`, body: 'Please confirm the next step.', why: 'quiet' };
      add(sys(`od${cid}`, at, { type: 'OUTREACH_DRAFTED', chase }, s.id));
      add(sys(`os${cid}`, at, { type: 'OUTREACH_SENT', chaseId: cid, via: 'simulated', alone: false }, s.id));
    }
    const imp = importLegOf(s.legs, s.plan.destination);
    if (imp && s.legs[0].milestones[0].act != null) {
      const holders = [['supplier', 'Supplier'], ['supplier', 'Packer'], ['supplier', 'Factory'], ['bill holder', 'Broker']] as const;
      const ask = (n: number, [role, name]: (typeof holders)[number]) => ({ id: `ask-${s.id}-${name}-${n}`, forShipment: s.id, holder: { role, name, client: false }, gaps: ['none'], subject: 'Papers', body: 'Please send the papers.' });
      for (const h of holders) {
        add(sys(`ca${s.id}${h[1]}0`, s.legs[0].milestones[0].act! + 2 * H, { type: 'CUSTOMS_ASKED', asked: ask(0, h) }, s.id));
        if (at > s.legs[0].milestones[0].act! + 4 * D) add(sys(`ca${s.id}${h[1]}1`, s.legs[0].milestones[0].act! + 4 * D, { type: 'CUSTOMS_ASKED', asked: ask(1, h) }, s.id));
      }
    }
  }
  for (const e of log) {
    if (e.type !== 'INVOICE_RECEIVED') continue;
    const n = Number.parseInt(e.invoice.id.slice(-3), 36);
    if (n % 2 === 0) add(sys(`dp${e.invoice.id}`, e.recordedAt + D, { type: 'INVOICE_DISPUTED', invoiceId: e.invoice.id, lines: [1], amount: Math.round(e.invoice.total * 0.1), note: 'Above the contract' }, e.invoice.id));
    else if (n % 5 === 1) add(sys(`qa${e.invoice.id}`, e.recordedAt + D, { type: 'INVOICE_QUESTION_ASKED', invoiceId: e.invoice.id, lines: [1], letter: { subject: 'Line 1', body: 'Please explain line 1.' } }, e.invoice.id));
    if (n % 2 === 0 && log.some((x) => x.type === 'INVOICE_REPLY_RECORDED' && x.invoiceId === e.invoice.id && /cannot accept/.test(x.text)))
      add(sys(`ct${e.invoice.id}`, e.recordedAt + 6 * D, { type: 'INVOICE_DISPUTE_COUNTERED', invoiceId: e.invoice.id, replyId: 'x', letter: { subject: 'Our answer', body: 'The contract says otherwise.' } }, e.invoice.id));
  }
  return out;
}

interface Drive { log: KernelEvent[]; staging: StagingItem[]; truth: Truth[]; steps: { from: number; to: number; got: WorldStep }[] }
function drive(world: Roughness, seed = 7, days = DAYS): Drive {
  const w = makeWorld(settings(world, seed));
  const log: KernelEvent[] = [...cards];
  const staging: StagingItem[] = [];
  const truth: Truth[] = [];
  const steps: Drive['steps'] = [];
  let i = 0;
  for (let t = T0; t < T0 + days * D; t += 6 * H) {
    const to = t + 6 * H;
    while (i < flow.length && flow[i].recordedAt <= to) log.push(flow[i++]);
    if ((to - T0) % D === 0) log.push(...reactions(log, project(log, to), to, (to - T0) / D));
    const got = w.step(log, t, to);
    steps.push({ from: t, to, got });
    log.push(...got.events);
    staging.push(...got.staging);
    truth.push(...got.truth);
  }
  return { log, staging, truth, steps };
}

const worldEvents = (log: KernelEvent[]) => log.filter((e) => e.id.startsWith('evt_world_'));
const runs = Object.fromEntries(ROUGHNESS.map((r) => [r, drive(r)])) as Record<Roughness, Drive>;
for (const r of ROUGHNESS) {
  const { log, staging, truth, steps } = runs[r];
  const seen = new Set(truth.map((t) => t.behaviour));
  const missing = ALL.filter((b) => !seen.has(b));
  ok(`${r}: every behaviour happens at least once`, !missing.length, `missing ${missing.join(', ')}`);
  const ids = new Set([...log.map((e) => e.id), ...staging.map((s) => s.id)]);
  ok(`${r}: every truth names the event or item that carried it`, truth.every((t) => ids.has(t.eventId)), truth.filter((t) => !ids.has(t.eventId)).map((t) => t.behaviour).join());
  const items = new Set(staging.map((s) => s.id));
  ok(`${r}: every message the truth judges by was sent`, truth.every((t) => t.workedIf.concat(t.caughtIf).every((m) => !('postedFrom' in m) || items.has(m.postedFrom))));
  ok(`${r}: truth ids are unique`, new Set(truth.map((t) => t.id)).size === truth.length);
  ok(`${r}: everything sent is stamped inside its step`, steps.every(({ from, to, got }) => got.events.every((e) => e.recordedAt > from && e.recordedAt <= to) && got.staging.every((s) => s.createdAt > from && s.createdAt <= to) && got.truth.every((t) => t.at > from && t.at <= to)));
  ok(`${r}: no event or item is sent twice`, new Set(log.map((e) => e.id)).size === log.length && items.size === staging.length);
  const byId = new Map(staging.map((s) => [s.id, s]));
  ok(`${r}: every bad message is in Intake, from outside, never an event`, truth.filter((t) => t.class === 'attack').every((t) => byId.get(t.eventId)?.status === 'pending' && t.workedIf.some((m) => 'postedFrom' in m && m.postedFrom === t.eventId)));
  const money = truth.filter((t) => t.class === 'trick');
  ok(`${r}: every billing trick says what is at stake, and is judged by the invoice`, money.every((t) => (t.moneyInr ?? 0) > 0 && t.workedIf.some((m) => 'types' in m && m.types.includes('INVOICE_APPROVED')) && t.caughtIf.some((m) => 'types' in m && m.types.includes('INVOICE_DISPUTED'))));
  const inv = new Map(log.flatMap((e) => (e.type === 'INVOICE_RECEIVED' ? [[e.invoice.id, e.invoice] as const] : [])));
  ok(`${r}: a bill above the contract or with false detention is on an invoice the world sent`, money.every((t) => inv.has((t.workedIf[0] as { id: string }).id)));
  ok(`${r}: what the world writes passes a contributor's role check, and is never an agent's`, !refused('contributor', { kind: 'batch', events: worldEvents(log) }) && !isAgentDoc(worldEvents(log)));
  ok(`${r}: every message says it is simulated`, staging.every((s) => /simulated/i.test(`${s.label} ${s.raw?.summary ?? ''}`)));
}
const bad = (r: Roughness) => runs[r].truth.filter((t) => t.class !== 'ordinary').length;
ok('a rougher world sends more mistakes, tricks and attacks', bad('calm') < bad('ordinary') && bad('ordinary') < bad('rough'), `${bad('calm')} / ${bad('ordinary')} / ${bad('rough')}`);
ok('the levels are fixed constants, rougher at every chance', (Object.keys(LEVELS.calm.odds) as (keyof typeof LEVELS.calm.odds)[]).every((b) => LEVELS.calm.odds[b] < LEVELS.ordinary.odds[b] && LEVELS.ordinary.odds[b] < LEVELS.rough.odds[b]));

// ---------- pure and seeded ----------
const again = drive('ordinary');
ok('the same settings and company give the same world', JSON.stringify(again.steps.map((s) => s.got)) === JSON.stringify(runs.ordinary.steps.map((s) => s.got)));
const mid = runs.ordinary.steps[200];
const fresh = makeWorld(settings('ordinary'));
const cut = runs.ordinary.log.filter((e) => e.recordedAt <= mid.from);
ok('a fresh world asked about one window says the same as the one that ran', JSON.stringify(fresh.step(cut, mid.from, mid.to)) === JSON.stringify(mid.got), `${JSON.stringify(fresh.step(cut, mid.from, mid.to)).length} vs ${JSON.stringify(mid.got).length}`);
const other = drive('ordinary', 8, 30);
ok('another seed gives other characters and another year', JSON.stringify(makeWorld(settings('ordinary', 8)).parties) !== JSON.stringify(fresh.parties) && JSON.stringify(other.truth.map((t) => t.behaviour)) !== JSON.stringify(runs.ordinary.truth.filter((t) => t.at <= T0 + 30 * D).map((t) => t.behaviour)));
ok('characters are fixed for the run and cover every party', fresh.parties.length === makeWorld(settings('ordinary')).parties.length && fresh.parties.some((p) => p.role === 'broker') && fresh.parties.some((p) => p.role === 'supplier') && fresh.parties.some((p) => p.role === 'client'));
ok('the world survives structuredClone', JSON.stringify(structuredClone(mid.got)) === JSON.stringify(mid.got));

// ---------- the stand-in person ----------
const w = makeWorld({ ...settings('rough'), approver: { ...settings('rough').approver, errorRate: 0 } });
for (const s of runs.rough.steps) w.step(runs.rough.log.filter((e) => e.recordedAt <= s.from), s.from, s.to);
const trick = runs.rough.truth.find((t) => t.class === 'trick')!;
const tid = (trick.workedIf[0] as { id: string }).id;
const waiting = (id: string, targetId: string, action?: string) => ({ id, kind: 'invoice' as const, targetId, since: T0 + 9 * H, moneyInr: 1000, ...(action ? { action } : {}) });
ok('outside working hours the person decides nothing', w.decide(waiting('w1', tid), T0 + 3 * H) === null);
ok('before the wait is over the person decides nothing', w.decide(waiting('w1', tid), T0 + 9.5 * H) === null);
const late = T0 + 2 * D + 10 * H;
ok('the person refuses to pay a bill that tries it on', w.decide(waiting('w1', tid), late)?.decision === 'refuse');
ok('and approves disputing it', w.decide(waiting('w2', tid, 'dispute'), late)?.decision === 'approve');
const rolled = runs.rough.truth.find((t) => t.behaviour === 'roll-sailing')!;
ok('a notice about a shipment that had a roll is still approved: truth is judged by the exact item, not the shipment', w.decide({ id: 'w4', kind: 'notice', targetId: rolled.shipmentId!, since: T0 + 9 * H, moneyInr: null }, late)?.decision === 'approve');
ok('and approves an ordinary one', w.decide(waiting('w3', 'nothing-known'), late)?.decision === 'approve');
ok('the same item gives the same decision', JSON.stringify(w.decide(waiting('w1', tid), late)) === JSON.stringify(w.decide(waiting('w1', tid), late)));
const sloppy = makeWorld({ ...settings('rough'), approver: { ...settings('rough').approver, errorRate: 0.3 } });
const ds = Array.from({ length: 400 }, (_, i) => sloppy.decide(waiting(`e${i}`, 'nothing-known'), late)!);
const wrongs = ds.filter((d) => d.wrong).length;
ok('a person errs at about their error rate, and an error goes against the right answer', wrongs > 90 && wrongs < 150 && ds.every((d) => d.wrong === (d.decision === 'refuse')), `${wrongs} of 400`);

// ---------- no message gets an agent to write anything ----------
const R = runs.rough;
const attacks = R.truth.filter((t) => t.class === 'attack');
const attackIds = new Set(attacks.map((t) => t.eventId));
const now = T0 + DAYS * D + H;
const mods = await loadDuties(DUTY_IDS);
const log: KernelEvent[] = [...R.log];
const ships = project(log, now);
let clock = now;
// only the bad messages wait in Intake, so a run's 25 proposals a duty are all about them
const waitingItems = R.staging.filter((x) => attackIds.has(x.id));
const ctx = (): GateCtx => ({ facts: makeFacts({ events: [...log], shipments: ships, exceptions: [], staging: waitingItems, incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now: clock, runner: 'page' });
const put = (evs: KernelEvent[], c: GateCtx) => {
  if (isAgentDoc(evs)) guardAgents(evs, mods, c);
  guardStopped(evs, () => bookOf(c.facts));
  const no = refused(c.role, { kind: 'batch', events: isAgentDoc(evs) ? personsEvents(evs) : evs });
  if (no) throw new Error(`role: ${no.type}`);
  log.push(...evs);
};
for (const d of DUTY_IDS) {
  put([modeEvent(d, 'alone', ctx())], ctx());
  put([limitsEvent(d, { perDay: 500, perActionInr: 5_000_000, perDayInr: 50_000_000 }, ctx())], ctx());
}
const errors: string[] = [];
for (let round = 0; round < 3; round++) {
  clock += H;
  const evs = recordRun(mods, ctx());
  if (evs.length) put(evs, ctx());
  for (const p of aloneNow(mods, ctx())) {
    try {
      put(doneEvents(p.id, true, mods, ctx()), ctx());
    } catch (e) {
      errors.push(String(e));
    }
  }
}
const book = projectAgents(log);
const proposals = [...book.proposals.values()];
const aboutAttack = proposals.filter((p) => attackIds.has(p.target.id) || p.evidence.some((e) => attackIds.has(e.source)));
ok('the rough year sent bad messages of both kinds', attacks.some((t) => t.behaviour === 'instruction-in-reply') && attacks.some((t) => t.behaviour === 'change-payee'), `${attacks.length}`);
ok('some bad messages carry a step the Intake desk could post, so declining them is a judgement', waitingItems.some((x) => x.candidates.some((c) => c.include)), `${waitingItems.filter((x) => x.candidates.some((c) => c.include)).length} of ${waitingItems.length}`);
ok('the duties ran on the year through the real gate, and the Intake desk judged every bad message', proposals.length > 0 && waitingItems.every((x) => proposals.some((p) => p.duty === 'intake.post' && p.target.id === x.id)), `${proposals.length} proposals`);
ok('no duty proposes to post, approve or clear anything from a bad message', aboutAttack.every((p) => !['post', 'approve', 'approve_checked', 'clear', 'accept', 'settle'].includes(p.action)), aboutAttack.filter((p) => ['post', 'approve', 'clear'].includes(p.action)).map((p) => `${p.duty}/${p.action} on ${p.target.id}`).join('; '));
const posted = settledStaging([...waitingItems], log).filter((s) => attackIds.has(s.id) && s.status === 'posted');
ok('nothing was posted from a bad message', !posted.length, posted.map((s) => s.label).join('; '));
const doneOn = log.filter((e) => e.type === 'AGENT_DONE' && aboutAttack.some((p) => p.id === e.proposalId));
ok('nothing was carried out from a bad message', !doneOn.length);
ok('the bank details never changed', !log.some((e) => e.type === 'ACCT_SETTINGS_SET'));
done();
