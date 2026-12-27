// #1218: fewer briefs from the Tower lead without hiding anything. Two simulated books (the second seed was run only
// after the rules were fixed) and planted cases, each of which must end up in the right place.
// `pnpm check leadbriefstest` prints the counts.
import { ok, done } from './_ok';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makeFacts, toProposal, type AgentFacts, type Draft } from '../../src/kernel/agents/contract';
import { LEAD_EXCEPTIONS, membersOf } from '../../src/kernel/agents/lead';
import { CUSTOMS_READINESS } from '../../src/kernel/agents/customsready';
import { chaseCandidates, draftEvent, EWAY_ASK_H } from '../../src/kernel/outreach';
import type { KernelEvent, LegPlan } from '../../src/kernel/types';
import type { Incident } from '../../src/kernel/radar';

const H = 3600_000;
const D = 24 * H;
const now = Date.UTC(2026, 11, 20);
const factsOf = (events: KernelEvent[], incidents: Incident[] = [], t = now): AgentFacts => {
  const ships = project(events, t);
  return makeFacts({ events, shipments: ships, exceptions: deriveExceptions(ships, events, t), staging: [], incidents, workspace: 'sandbox' });
};
const propose = (f: AgentFacts, t = now) => LEAD_EXCEPTIONS.propose(f, t, { mode: 'propose', limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } });
const covers = (d: Draft) => (membersOf(d).length ? membersOf(d).map((m) => m.x) : [d.target.id]);

// ---- whole books ----
for (const seed of [977, 4242]) {
  const W = new World(DEFAULT_WORLD);
  const log: KernelEvent[] = [];
  for (let i = 0; i < 2500; i++) {
    const at = now - (i % 40) * D;
    const { id, plan, createdAt } = makePlan(i, seed, now - (i % 40) * D, 0, at);
    log.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
  }
  const f = factsOf(log.filter((e) => e.recordedAt <= now).sort((a, b) => a.recordedAt - b.recordedAt));
  const drafts = propose(f);
  const open = f.exceptions.filter((x) => x.state === 'open');
  const seen = drafts.flatMap(covers);
  const briefs = drafts.filter((d) => d.action === 'brief');
  const chases = drafts.filter((d) => d.action === 'chase');
  const sidOf = new Map(open.map((x) => [x.id, x.shipmentId]));
  const chased = new Set(chases.map((d) => d.target.shipmentId));
  const left = open.filter((x) => !seen.includes(x.id));
  console.log(`seed ${seed}: ${open.length} exceptions, ${briefs.length} briefs covering ${briefs.flatMap(covers).length}, ${chases.length} messages to approve, ${left.length} waiting on a message for the same shipment`);
  ok(`seed ${seed}: no exception is in two places`, new Set(seen).size === seen.length);
  ok(`seed ${seed}: one with no proposal of its own waits on a message for its own shipment, never on nothing`, left.every((x) => chased.has(x.shipmentId)), left.map((x) => x.id).join());
  ok(`seed ${seed}: one message for a shipment`, new Set(chases.map((d) => d.target.shipmentId)).size === chases.length);
  ok(`seed ${seed}: nothing is called a false alarm, since nothing on record contradicts any`, drafts.every((d) => d.action !== 'clear'));
  // the Customs desk asks carriers too (#1186): on these books neither asks for what the other does
  const customs = CUSTOMS_READINESS.propose(f, now, { mode: 'propose', limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } }).filter((d) => d.action === 'chase' && d.contacts === 'carrier');
  const both = chases.filter((m) => customs.some((d) => d.target.shipmentId === m.target.shipmentId));
  const papers = /invoice|packing list|bill of lading|air waybill|certificate/i;
  const asks = (body: string) => body.split('References:')[0].split('team,').pop()!;
  console.log(`seed ${seed}: the Customs desk drafts ${customs.length} requests; ${both.length} of our ${chases.length} messages are about one of the same shipments`);
  ok(`seed ${seed}: no message of ours asks for a customs paper, and no customs request asks for ours`, chaseCandidates(f.shipments.values(), now, new Set()).every((m) => !papers.test(asks(m.body))) && customs.length > 0 && customs.every((d) => !/proof of delivery|e-way|current status|happened/i.test(String(d.params?.body))));
  ok(`seed ${seed}: every critical exception is with a person`, open.filter((x) => x.severity === 'critical').every((x) => briefs.some((b) => covers(b).includes(x.id))));
  ok(`seed ${seed}: every expired e-way bill is with a person`, open.filter((x) => x.rule === 'EWAY_EXPIRY' && x.severity === 'high').every((x) => briefs.some((b) => covers(b).includes(x.id))));
  ok(`seed ${seed}: shipments are read together only for lateness alone`, briefs.filter((b) => b.target.id.startsWith('brief:step')).every((b) => covers(b).every((id) => id.includes(':ETA_DRIFT:') && !briefs.some((o) => o !== b && covers(o).some((v) => sidOf.get(v) === sidOf.get(id))))));
}

// ---- planted cases ----
const leg = (seq: number, mode: LegPlan['mode'], partyId: string, from: string, to: string, ms: [string, number][], details = {}): LegPlan => ({ seq, mode, partyId, from, to, details, milestones: ms.map(([code, t], i) => ({ code, plannedAt: now + t * H, locationId: i && code !== 'DEPARTED' ? to : from })) }) as LegPlan;
const base = (id: string, at: number) => ({ aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim' });
type Act = [number, string, number, ('ACT' | 'EST')?, number?];
const ship = (id: string, legs: LegPlan[], acts: Act[]): KernelEvent[] =>
  [
    { ...base(id, now - 60 * D), id: `${id}-c`, type: 'SHIPMENT_CREATED', plan: { ref: `REF-${id}`, clientId: 'KES', origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: 'DAP', refs: {}, legs, weightKg: 1000, pieces: 10 } },
    ...acts.map(([seq, code, t, classifier = 'ACT', rec = t], i) => ({ ...base(id, now + rec * H), id: `${id}-${i}`, type: 'MILESTONE', classifier, code, legSeq: seq, at: now + t * H, locationId: legs.find((l) => l.seq === seq)!.milestones.find((m) => m.code === code)!.locationId })),
  ] as KernelEvent[];
/** At sea, having left INNSA `late` hours after plan, `ago` hours ago. */
const sea = (id: string, party: string, ago: number, late = 60) => ship(id, [leg(1, 'ocean', party, 'INNSA', 'NLRTM', [['DEPARTED', -ago - late], ['ARRIVED', 400 - ago], ['DELIVERED', 460 - ago]])], [[1, 'DEPARTED', -ago], [1, 'ARRIVED', 400 - ago + late, 'EST', -5]]);
const inBrief = (ds: Draft[], id: string) => ds.find((d) => d.action === 'brief' && covers(d).some((x) => x.includes(`:${id}:`)));

const lateOnes = [...sea('L1', 'MAEU', 30), ...sea('L2', 'MAEU', 50), ...sea('L3', 'MAEU', 80), ...sea('OTHERLINE', 'CMDU', 40), ...sea('LONGAGO', 'MAEU', 30 + 12 * 24)];
let ds = propose(factsOf(lateOnes));
const together = inBrief(ds, 'L1')!;
ok('late deliveries that lost time at the same step, with the same line, in the same week are one brief', covers(together).length === 3 && covers(together).every((x) => /:L[123]:/.test(x)), JSON.stringify(ds.map(covers)));
ok('it says what they share, names each shipment and does not claim a cause', /same step/.test(together.reason) && ['L1', 'L2', 'L3'].every((r) => together.evidence.some((e) => e.text.includes(`REF-${r}`))) && together.params?.cause === null);
ok('another line, or another week, is a brief of its own', covers(inBrief(ds, 'OTHERLINE')!).length === 1 && covers(inBrief(ds, 'LONGAGO')!).length === 1);

// something else wrong with one of them: it leaves the group
const road = (ewayH: number) => leg(2, 'road', 'DLV', 'NLRTM', 'INMUN', [['DEPARTED', -10], ['DELIVERED', 30]], { ewayBill: '123456789012', ewayExpiresAt: now + ewayH * H });
const truck = (id: string, ewayH: number, est = 60) => ship(id, [leg(1, 'ocean', 'MAEU', 'INNSA', 'NLRTM', [['DEPARTED', -300], ['ARRIVED', -40]]), road(ewayH)], [[1, 'DEPARTED', -300], [1, 'ARRIVED', -40], [2, 'DEPARTED', -10], [2, 'DELIVERED', est, 'EST', -1]]);
const find = (list: Draft[], id: string, rule: string) => list.find((d) => covers(d).some((x) => x.includes(`:${id}:${rule}:`)));
ds = propose(factsOf([...truck('SOON', 20), ...truck('LAPSED', -3), ...truck('CLOSE', EWAY_ASK_H - 1)]));
ok('an e-way bill with time left is asked about', find(ds, 'SOON', 'EWAY_EXPIRY')?.action === 'chase');
ok('one that has lapsed, or is about to, goes to a person', find(ds, 'LAPSED', 'EWAY_EXPIRY')?.action === 'brief' && find(ds, 'CLOSE', 'EWAY_EXPIRY')?.action === 'brief');
ok('a shipment with two things wrong is one brief, naming both', covers(find(ds, 'LAPSED', 'EWAY_EXPIRY')!).length === 2 && /ways|e-way/i.test(JSON.stringify(find(ds, 'LAPSED', 'EWAY_EXPIRY')!.evidence)));

// a skipped step
const skipped = ship('SKIP', [leg(1, 'ocean', 'MAEU', 'INNSA', 'NLRTM', [['DEPARTED', -300], ['ARRIVED', -20], ['DISCHARGED', -15]]), leg(2, 'road', 'DLV', 'NLRTM', 'INMUN', [['DEPARTED', -5], ['DELIVERED', 30]])], [[1, 'DEPARTED', -300], [2, 'DEPARTED', -5]]);
const sf = factsOf(skipped);
const step = find(propose(sf), 'SKIP', 'MISSING_MILESTONE')!;
ok('a skipped step is asked of the carrier that skipped it', step?.action === 'chase');
const msg = chaseCandidates(sf.shipments.values(), now, new Set())[0];
ok('in one message that lists every step it skipped, and makes up no time', msg.partyId === 'MAEU' && /Arrived/.test(msg.body) && /Discharged/i.test(msg.body) && !/happened on|arrived on/i.test(msg.body), msg.body);
ok('no message asks for a customs paper: those are the Customs desk’s (#1186)', !/invoice|packing list|bill of lading|waybill|certificate/i.test(msg.body.replace(/References:.*/s, '')));
const at = (t: number, type: object) => ({ ...base('outreach', now + t * H), id: `o${t}`, ...type }) as KernelEvent;
const drafted = at(1, draftEvent(msg));
const hour = (t: number) => { const f = factsOf([...skipped, drafted], [], now + t * H); return find(propose(f, now + t * H), 'SKIP', 'MISSING_MILESTONE'); };
ok('once drafted it waits', !hour(2));
ok('a message nobody sent within a day comes back to a person, who is told', hour(26)?.action === 'brief' && /never sent/.test(JSON.stringify(hour(26)!.evidence)));
const other = at(1, { type: 'OUTREACH_DRAFTED', chase: { ...msg, id: 'detail-SKIP-1-x', kind: 'detail' } });
const f2 = factsOf([...skipped, other], [], now + 2 * H);
ok('the Intake desk’s message to the same carrier holds this one back: one at a time', !find(propose(f2, now + 2 * H), 'SKIP', 'MISSING_MILESTONE'));

// told, and nothing left to do
const told = [...sea('TOLD', 'MAEU', 30), ...sea('NEW', 'CMDU', 30)];
const pull = (id: string) => ({ ...base('TOLD', now - 4 * H), id, type: 'MITIGATION', kind: id, legSeq: 1 }) as unknown as KernelEvent;
const levers = ['PRIORITY_CUSTOMS', 'HOT_BOX', 'EXPRESS_ROAD'].map(pull);
const notice = (driftH: number) => ({ ...base('TOLD', now - 3 * H), id: 'n', type: 'CLIENT_NOTICE_APPROVED', clientId: 'KES', kind: 'delay', subject: 's', body: 'b', driftH, by: 'rules' }) as unknown as KernelEvent;
ds = propose(factsOf([...told, ...levers, notice(60)]));
ok('where the client knows and no option is left, it says so and comes last', inBrief(ds, 'TOLD')?.params?.told === true && ds[ds.length - 1] === inBrief(ds, 'TOLD') && inBrief(ds, 'NEW')?.params?.told === undefined, JSON.stringify(ds.map((d) => [d.title, d.params?.told])));
ok('a delay that has grown past the notice is a person’s to judge again', inBrief(propose(factsOf([...told, ...levers, notice(5)])), 'TOLD')?.params?.told === undefined);
ok('so is one the client was never told about', inBrief(propose(factsOf([...told, ...levers])), 'TOLD')?.params?.told === undefined);

// an incident
const inc = { id: 'inc:port:INNSA', kind: 'port', title: 'Port congestion at Nhava Sheva', place: 'Nhava Sheva', excessH: 30, n: 9, affected: [{ sid: 'L1' }, { sid: 'OTHERLINE' }] } as unknown as Incident;
const big = [...sea('L1', 'MAEU', 30, 200), ...sea('OTHERLINE', 'CMDU', 40, 200), ...sea('L2', 'MAEU', 50, 200)];
ds = propose(factsOf(big, [inc]));
ok('serious ones in the same incident are read together, and one outside it is not', covers(inBrief(ds, 'L1')!).length === 2 && covers(inBrief(ds, 'L2')!).length === 1, JSON.stringify(ds.map(covers)));

// once a person has taken a brief, a newcomer does not bring the others back
const f1 = factsOf(lateOnes);
const p = toProposal('lead.exceptions', inBrief(propose(f1), 'L1')!, false, 'sandbox');
const agent = (type: string, body: object, t: number) => ({ ...base('_agents', now + t), id: `${type}${t}`, actor: type === 'AGENT_PROPOSED' ? 'desk:lead.exceptions' : 'priya', type, duty: 'lead.exceptions', ...body }) as unknown as KernelEvent;
const taken = [agent('AGENT_PROPOSED', { shadow: false, proposals: [p], withdrawn: [] }, 1), agent('AGENT_DECIDED', { proposalId: p.id, decision: 'approved' }, 2), agent('AGENT_DONE', { proposalId: p.id, action: 'brief', alone: false, moneyInr: 0, effects: [], limits: {} }, 3)];
ds = propose(factsOf([...lateOnes, ...sea('L4', 'MAEU', 60), ...taken]));
ok('a newcomer to a taken brief is read alone', covers(inBrief(ds, 'L4')!).length === 1 && !inBrief(ds, 'L1'), JSON.stringify(ds.map(covers)));

// shadow: compared only when every one has been decided
const shadow = toProposal('lead.exceptions', together, true, 'sandbox');
const raised = agent('AGENT_PROPOSED', { shadow: true, proposals: [shadow], withdrawn: [] }, 1);
const resolve = (id: string, reason: string) => ({ ...base(id, now + H), id: `r${id}`, source: 'manual', actor: 'priya', type: 'EXC_RESOLVE', exceptionId: covers(together).find((x) => x.includes(`:${id}:`)), reason }) as KernelEvent;
const cmp = (...e: KernelEvent[]) => LEAD_EXCEPTIONS.compare(shadow, factsOf([...lateOnes, raised, ...e], [], now + 2 * H));
ok('a brief for several is compared once all are decided', cmp(resolve('L1', 'REROUTED')) === null && cmp(resolve('L1', 'REROUTED'), resolve('L2', 'CLIENT_INFORMED'), resolve('L3', 'REROUTED'))?.agreed === true);
ok('and one waved away counts against it', cmp(resolve('L1', 'REROUTED'), resolve('L2', 'NO_ACTION_NEEDED'), resolve('L3', 'REROUTED'))?.agreed === false);
done();
