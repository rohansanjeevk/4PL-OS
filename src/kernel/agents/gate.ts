// The gate for agents (#1181): the only way anything an agent proposes or does reaches the log.
//
//   runner      `recordRun` and `aloneNow` turn a duty's judgement into events, for a page or the scheduled worker
//   people      `decideEvents` records a person's decision and carries an approved proposal out as that person
//   the check   `guardAgents` runs inside the kernel's `put` on every write, whoever made it. It works out again, from the
//               log and the duty's own code, what may be written now, and refuses a document that differs in any way: a
//               made-up proposal, another amount, an extra event, a forged approval, an actor posing as a desk
//   alone       every line of `aloneErrors` must pass: not stopped, set to act alone, an action that may be, nobody
//               contacted, inside the admin's limits and the one all agents share (#1459), earned from its record. A model's
//               words are in none of them
//   the Checker its faults (checker.ts, #1189) are one more reason to wait, worked out again on every write. It can only add
import type { KernelEvent } from '../types';
import { roleFor, type Role } from '../roles';
import { evtId } from '../ids';
import { checkProposal, faultKey, isCheck, lookFacts, lookPrompt, readLook, type Fault } from '../checker';
import {
  AGENT_EVENT_TYPES,
  AGENT_MODES,
  checkedWords,
  CHECKER_ACTOR,
  deskActor,
  isDesk,
  PROPOSALS_PER_RUN,
  proposalId,
  toProposal,
  validAgentLimits,
  type AgentEv,
  type AgentFacts,
  type AgentLimits,
  type AgentMode,
  type ChangedTargets,
  type Decision,
  type Draft,
  type DutyId,
  type DutyModule,
  type Proposal,
  type StopScope,
} from './contract';
import { DUTIES, EXISTING, isDuty, isScope, mayWriteAlone, needsTwin, SPENDS } from './registry';
import { cannot, FRESH_MS, rehearsalWaits, type Rehearsal, type Trial } from './rehearse';
import { sharedWaits } from '../sharedlimit';
import { bareLimits, earnedActions, identityOf, isStopped, limitErrors, limitsOf, logFingerprint, modeOf, policyOf, projectAgentsFolded, type AgentBook, type BookedProposal } from './book';

export interface GateCtx {
  facts: AgentFacts;
  role: Role;
  me: string;
  now: number;
  /** the scheduled worker only drafts: with nobody there, nothing is done alone (rule 4, #1191) */
  runner: 'page' | 'worker';
  /** what the twin showed (#1188), by proposal id outside shadow mode: only results this runner worked out itself, never
   *  one a document brings */
  rehearsed?: ReadonlyMap<string, Rehearsal>;
}
export type Modules = Partial<Record<DutyId, DutyModule>>;
export async function loadDuties(ids: Iterable<DutyId>): Promise<Modules> {
  const out: Modules = {};
  await Promise.all([...new Set(ids)].map(async (id) => {
    const m = await DUTIES[id].load?.();
    if (m) out[id] = m;
  }));
  return out;
}
export const bookOf = (f: AgentFacts): AgentBook => f.once('agents:book', () => projectAgentsFolded(f.events as KernelEvent[], f.workspace));
// Worked out for one log at one moment, the same whoever asks again at that
// moment: the runner, then guardAgents re-working the same document in put.
// Keyed by a fingerprint of the log's event objects (ids alone repeat across
// different logs), the shipments/exceptions/staging/incidents objects the
// facts rest on, and the moment, so a different log or changed staging never
// reads a stale answer. A document that differs from the cached working
// still refuses.
const factsKeyOf = (f: AgentFacts) =>
  `${f.workspace}|${f.events.length}|${logFingerprint(f.events as KernelEvent[])}|${identityOf(f.shipments)}|${identityOf(f.exceptions)}|${identityOf(f.archived)}|${f.staging.map((x) => identityOf(x)).join(',')}|${f.incidents.map((x) => identityOf(x)).join(',')}`;
const gateCache = new Map<string, unknown>();
const cached = <T,>(key: string, make: () => T): T => {
  if (!gateCache.has(key)) {
    if (gateCache.size > 512) gateCache.clear();
    gateCache.set(key, make());
  }
  return gateCache.get(key) as T;
};
// ---------- proposing only what changed (#1543, second slice) ----------
// A duty's last look: what it proposed, at what moment, over which prefix of
// the log. When the log only grew since (checked by the same fingerprint as
// the book), the policy is the same, and the staging and incidents a duty
// reads are the very objects it last saw, the gate offers the duty the
// appended events and the targets they touch, and it works out only those
// (`proposeChanged`), or says it cannot and is asked in full. Bookkeeping
// events alone change no duty's drafts, except the lead and taught duties,
// whose briefs and cases read what people decided. The same events give the
// same drafts, in the same order, as asking in full: a duty that cannot
// promise that returns null.
interface LastLook {
  count: number;
  print: string;
  now: number;
  policy: string;
  staging: number[];
  incidents: number[];
  drafts: Map<string, Draft>;
}
const lastLooks = new Map<string, LastLook>();
const STAGING_DUTIES = new Set<DutyId>(['customs.readiness', 'intake.post', 'lead.exceptions']);
const BOOKKEEPING = new Set(['AGENT_PROPOSED', 'AGENT_COMPARED', 'AGENT_CHECKED', 'AGENT_OUTCOME']);
const lookKey = (m: DutyModule, c: GateCtx) => `${c.facts.workspace}|${m.id}|${identityOf(m)}|${c.facts.events[0]?.id ?? ''}`;
function lastLook(m: DutyModule, c: GateCtx, policy: string): { look: LastLook; appended: KernelEvent[] } | null {
  const look = lastLooks.get(lookKey(m, c));
  const events = c.facts.events as KernelEvent[];
  if (!look || look.policy !== policy || look.count > events.length || logFingerprint(events, look.count) !== look.print) return null;
  if (STAGING_DUTIES.has(m.id) && (look.staging.length !== c.facts.staging.length || look.staging.some((n, i) => n !== identityOf(c.facts.staging[i])))) return null;
  if (m.id === 'lead.exceptions' && (look.incidents.length !== c.facts.incidents.length || look.incidents.some((n, i) => n !== identityOf(c.facts.incidents[i])))) return null;
  return { look, appended: events.slice(look.count) };
}
const inertFor = (m: DutyModule, appended: readonly KernelEvent[]) =>
  appended.every((e) => BOOKKEEPING.has(e.type) || (e.type.startsWith('AGENT_') && m.id !== 'lead.exceptions' && !m.id.includes('.taught-')));
function changedOf(appended: readonly KernelEvent[], look: LastLook, now: number): ChangedTargets {
  const ids = new Set<string>();
  const shipmentIds = new Set<string>();
  const types = new Set<string>();
  for (const e of appended) {
    types.add(e.type);
    if (e.shipmentId && !e.shipmentId.startsWith('_')) shipmentIds.add(e.shipmentId);
    for (const v of Object.values(e)) if (typeof v === 'string') ids.add(v);
    const inv = (e as { invoice?: { id?: string } }).invoice;
    if (inv?.id) ids.add(inv.id);
  }
  return { events: appended, ids, shipmentIds, types, timeChanged: now !== look.now, lastNow: look.now, last: [...look.drafts.values()] };
}
/**
 * A check for the quick paths (#2128): while on, every draft a duty gives through `proposeChanged` or an unchanged last
 * look is compared with what a full `propose` gives at the same moment, and each difference is kept in `quickCheck.misses`.
 * For tests and diagnostics only; it makes every look a full one as well.
 */
export const quickCheck = { on: false, misses: [] as { duty: DutyId; path: 'kept' | 'changed'; why: string }[] };
const draftsKey = (duty: DutyId, ds: readonly Draft[]) => ds.filter((d) => !draftErrors(duty, d).length).map((d) => `${proposalId(duty, d, false)}:${JSON.stringify(ordered(d))}`);
/** Everything a duty would propose now, checked, by its id outside shadow mode. */
function draftsNow(m: DutyModule, c: GateCtx): Map<string, Draft> {
  const policy = policyOf(bookOf(c.facts), m.id);
  return new Map(cached(`drafts|${factsKeyOf(c.facts)}|${m.id}|${identityOf(m)}|${c.now}|${JSON.stringify(policy)}`, () => {
    const prior = lastLook(m, c, JSON.stringify(policy));
    let drafts: Draft[] | null = null;
    if (prior && c.now === prior.look.now && inertFor(m, prior.appended)) drafts = [...prior.look.drafts.values()];
    else if (prior && m.proposeChanged) drafts = m.proposeChanged(c.facts, c.now, policy, changedOf(prior.appended, prior.look, c.now));
    const out = new Map<string, Draft>();
    if (quickCheck.on && drafts !== null) {
      const quick = draftsKey(m.id, drafts), full = draftsKey(m.id, m.propose(c.facts, c.now, policy));
      if (quick.join('\n') !== full.join('\n')) {
        const fs = new Set(full), qs = new Set(quick);
        const why = quick.length === full.length && quick.every((x) => fs.has(x)) ? 'the same drafts in another order' : `quick only: ${quick.filter((x) => !fs.has(x)).map((x) => x.slice(0, 160)).join(' | ') || 'none'}; full only: ${full.filter((x) => !qs.has(x)).map((x) => x.slice(0, 160)).join(' | ') || 'none'}`;
        quickCheck.misses.push({ duty: m.id, path: prior && c.now === prior.look.now && inertFor(m, prior.appended) ? 'kept' : 'changed', why });
      }
    }
    for (const d of drafts ?? m.propose(c.facts, c.now, policy)) {
      const bad = draftErrors(m.id, d);
      // A malformed proposal cannot be acted on, but must not prevent valid drafts or other duties from running.
      if (bad.length) continue;
      const id = proposalId(m.id, d, false);
      if (!out.has(id)) out.set(id, d);
    }
    const events = c.facts.events as KernelEvent[];
    if (lastLooks.size > 64) lastLooks.clear();
    lastLooks.set(lookKey(m, c), {
      count: events.length,
      print: logFingerprint(events),
      now: c.now,
      policy: JSON.stringify(policy),
      staging: c.facts.staging.map((x) => identityOf(x)),
      incidents: c.facts.incidents.map((x) => identityOf(x)),
      drafts: out,
    });
    return out;
  }));
}
const text = (v: unknown, n: number) => typeof v === 'string' && v.trim().length > 0 && v.length <= n;
/** What is wrong with a draft, in the words a builder needs. */
export function draftErrors(duty: DutyId, d: Draft): string[] {
  const a = Object.hasOwn(DUTIES[duty].actions, d.action) ? DUTIES[duty].actions[d.action] : null;
  if (!a) return [`"${d.action}" is not one of its actions.`];
  const out: string[] = [];
  if (d.contacts !== a.contacts) out.push(`"${d.action}" contacts ${a.contacts}, not ${d.contacts}.`);
  if (!text(d.target?.id, 200) || !text(d.target?.ref, 200) || !text(d.key, 200)) out.push('A target and a key are needed.');
  if (!text(d.title, 200) || !text(d.reason, 600)) out.push('A title and a reason are needed.');
  if (!Array.isArray(d.evidence) || !d.evidence.length || d.evidence.length > 12 || !d.evidence.every((e) => text(e.text, 400) && text(e.source, 200))) out.push('One to twelve pieces of evidence are needed, each with its source.');
  if (d.moneyInr !== null && !(typeof d.moneyInr === 'number' && Number.isFinite(d.moneyInr) && d.moneyInr >= 0)) out.push('Money is an amount of zero or more, or null when it is not known.');
  if (JSON.stringify(d.params ?? {}).length > 6000) out.push('Its parameters are too long.');
  return out;
}

const ordered = (v: unknown): unknown => (Array.isArray(v) ? v.map(ordered) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordered(x)])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
const substance = (d: Draft) => ({ action: d.action, target: d.target, key: d.key, moneyInr: d.moneyInr, contacts: d.contacts, params: d.params ?? {} });
/** The proposal as the duty's code makes it now, or an error when the facts behind it have changed. */
function current(p: Proposal, m: DutyModule, c: GateCtx): Proposal {
  // Verifying one proposal after each decision used to ask the duty for
  // everything it would propose (#1543). When the moment and policy are the
  // last look's and nothing appended since can change this target's draft,
  // the draft from that look is the answer, present or absent.
  const policy = JSON.stringify(policyOf(bookOf(c.facts), m.id));
  const prior = lastLook(m, c, policy);
  if (prior && c.now === prior.look.now && (inertFor(m, prior.appended) || m.draftStands?.(p, prior.appended))) {
    const d = prior.look.drafts.get(proposalId(p.duty, p, false));
    const quickSays = !!d && same(substance(d), substance(p));
    if (quickCheck.on) {
      const f = m.propose(c.facts, c.now, policyOf(bookOf(c.facts), m.id)).find((x) => proposalId(m.id, x, false) === proposalId(p.duty, p, false));
      const fullSays = !!f && !draftErrors(m.id, f).length && same(substance(f), substance(p));
      if (quickSays !== fullSays) quickCheck.misses.push({ duty: m.id, path: 'kept', why: `current(): the last look says ${quickSays ? 'up to date' : 'out of date'}, a full look ${fullSays ? 'up to date' : 'out of date'} (${p.target.id})` });
    }
    if (!quickSays) throw new Error('The facts have changed since this was proposed, so it is out of date.');
    return p;
  }
  const d = draftsNow(m, c).get(proposalId(p.duty, p, false));
  if (!d || !same(substance(d), substance(p))) throw new Error('The facts have changed since this was proposed, so it is out of date.');
  return p;
}

/** Why a proposal may not be carried out with no person; empty when it may. */
export function aloneErrors(p: BookedProposal, c: GateCtx): string[] {
  return [...cached(`alone|${factsKeyOf(c.facts)}|${p.id}|${identityOf(p)}|${c.now}|${c.runner}|${JSON.stringify(c.rehearsed?.get(p.id) ?? null)}`, () => aloneErrorsNow(p, c))];
}
function aloneErrorsNow(p: BookedProposal, c: GateCtx): string[] {
  const b = bookOf(c.facts);
  const a = DUTIES[p.duty]?.actions[p.action];
  if (!a) return ['This is not one of its actions.'];
  const out: string[] = [];
  if (c.runner !== 'page') out.push('With nobody there, it only drafts.');
  if (isStopped(b, p.duty)) out.push('It is stopped.');
  if (modeOf(b, p.duty) !== 'alone') out.push('It is not set to act alone.');
  if (!a.alone) out.push(`"${a.label}" always needs a person.`);
  if (a.contacts !== 'none' || p.contacts !== 'none') out.push(`It contacts ${a.contacts === 'none' ? p.contacts : a.contacts === 'authority' ? 'an authority' : `a ${a.contacts}`}, which always needs a person.`);
  if (!a.effects.every(mayWriteAlone)) out.push('It writes something only a person may write.');
  if (a.effects.some((t) => SPENDS.has(t)) && !(p.moneyInr && p.moneyInr > 0)) out.push('It spends money, and the amount is not known.');
  out.push(...limitErrors(b, p.duty, p.moneyInr, c.now), ...sharedWaits(p.moneyInr ?? 0, c.facts.events, c.now));
  if (needsTwin(a)) out.push(...rehearsalWaits(c.rehearsed?.get(p.id), c.now));
  const f = c.facts;
  if (!earnedActions(b, p.duty, f.events as KernelEvent[], f.workspace).has(p.action)) out.push('This kind of action has not earned it yet.');
  if ([...b.proposals.values()].some((o) => o.duty === p.duty && o.action === p.action && o.target.id === p.target.id && (o.status === 'refused' || o.status === 'changed'))) out.push('A person decided against this for the same item before.');
  return [...new Set(out)];
}

// ---------- the Checker (#1189) ----------
/** The Checker's faults in a proposal now: its rules, worked out afresh, and whatever Claude has raised before. */
export function faultsNow(p: Proposal & Pick<BookedProposal, 'checked'>, m: DutyModule, c: GateCtx): Fault[] {
  const rules = cached(`faults|${factsKeyOf(c.facts)}|${p.id}|${identityOf(p)}|${identityOf(m)}|${c.now}`, (): Fault[] => {
    try {
      return checkProposal(p, effectsOf(m, p, c, deskActor(p.duty), c.now + 2), c.facts, c.now);
    } catch (e) {
      return [{ check: 'current', why: `It can no longer be carried out: ${(e as Error).message}`.slice(0, 240), by: 'rules' }];
    }
  });
  return [...rules, ...(p.checked?.ai ?? [])];
}
// The events carrying a proposal out, worked out once for these facts:
// deciding and then guarding the decision ask the same question (#1543).
const effectsCache = new WeakMap<object, Map<string, KernelEvent[]>>();
function effectsOf(m: DutyModule, p: Proposal, c: GateCtx, actor: string, at: number): KernelEvent[] {
  let held = effectsCache.get(c.facts);
  if (!held) effectsCache.set(c.facts, (held = new Map()));
  const key = `${identityOf(m)}|${p.id}|${actor}|${at}`;
  const hit = held.get(key);
  if (hit) return hit;
  const out = m.effects(p, c.facts, { actor, at });
  held.set(key, out);
  return out;
}
/** Why the Checker sends a proposal to a person. With the Checker stopped, everything goes to a person. */
const checkerErrors = (p: BookedProposal, m: DutyModule, c: GateCtx): string[] => (bookOf(c.facts).stops.has('checker') ? ['The Checker is stopped.'] : faultsNow(p, m, c).map((f) => `The Checker: ${f.why}`));
/** What Claude found, as the one event it may lead to. It holds faults only, so nothing in it can let anything through. */
function lookEvent(duty: DutyId, proposalId: string, faults: Fault[], ai: { calls: number; chars: number }, c: GateCtx): KernelEvent {
  const p = bookOf(c.facts).proposals.get(proposalId);
  if (!p || p.duty !== duty || p.status !== 'waiting') throw new Error('This proposal is not waiting for a decision.');
  const bare = faults.slice(0, 5).map((f) => ({ check: isCheck(f?.check) ? f.check : 'record', why: String(f?.why ?? '').slice(0, 240), by: 'ai' as const }));
  return agentEvent(evtId('agent', p.id, 'looked', c.now), p.id, CHECKER_ACTOR, c.now, { type: 'AGENT_CHECKED', duty, by: 'ai', items: [{ proposalId, faults: bare }], ai: { calls: Math.max(1, Math.round(Number(ai?.calls) || 1)), chars: Math.max(0, Math.round(Number(ai?.chars) || 0)) } });
}
/** Asks Claude to look for a fault the rules do not know. Null when it did not answer or its answer does not read: the
 *  rules' own faults stand either way. */
export async function claudeLook(p: BookedProposal, m: DutyModule, now: () => GateCtx, ask: (prompt: string) => Promise<unknown>): Promise<KernelEvent | null> {
  const c = now();
  const effects = effectsOf(m, p, c, deskActor(p.duty), c.now + 2);
  const prompt = lookPrompt(p, effects, c.facts, c.now);
  const reply = await ask(prompt).catch(() => null);
  const faults = readLook(reply, lookFacts(p, effects, c.facts, c.now));
  return faults && lookEvent(p.duty, p.id, faults, { calls: 1, chars: prompt.length + JSON.stringify(reply).length }, now());
}

const agentEvent = (id: string, aggregateId: string, actor: string, at: number, body: object) => ({ id, aggregateId, shipmentId: '_agents', occurredAt: at, recordedAt: at, source: isDesk(actor) ? 'system' : 'manual', actor, ...body }) as unknown as KernelEvent;

/** Proposals to try in the twin before `recordRun`: the new ones, and those waiting that may be done alone. A runner runs the
 *  trials and puts each result, and each sentence, in `GateCtx.rehearsed` under its id. */
export function trialsNow(mods: Modules, c: GateCtx): { id: string; trial: Trial | Rehearsal }[] {
  const b = bookOf(c.facts);
  return (Object.values(mods) as DutyModule[]).flatMap((m) => {
    const mode = modeOf(b, m.id);
    if (mode === 'off' || isStopped(b, m.id)) return [];
    if (!Object.values(DUTIES[m.id].actions).some(needsTwin)) return [];
    return [...draftsNow(m, c)].filter(([id, d]) => needsTwin(DUTIES[m.id].actions[d.action]) && (b.proposals.has(id) ? b.proposals.get(id)!.status === 'waiting' && mode === 'alone' : !b.proposals.has(proposalId(m.id, d, mode === 'shadow'))) && !(c.now - (c.rehearsed?.get(id)?.at ?? -Infinity) < FRESH_MS))
      .slice(0, PROPOSALS_PER_RUN)
      .map(([id, d]) => {
        const t = m.trial?.(d, c.facts, c.now) ?? 'Not tried in the twin: its desk has not said how.';
        return { id, trial: typeof t === 'string' ? cannot(t, d.key, c.now) : t };
      });
  });
}
/** One run of the duties that are on: what is new, what is no longer needed, what people did about shadow proposals and
 *  how finished ones turned out. Nothing when nothing changed, so a quiet run writes nothing. `words` and `ai` come from
 *  Claude, by proposal id, and only change how a reason reads. */
export function recordRun(mods: Modules, c: GateCtx, said: { words?: Record<string, string>; ai?: Partial<Record<DutyId, { calls: number; chars: number }>> } = {}): KernelEvent[] {
  const key = `run|${factsKeyOf(c.facts)}|${c.now}|${c.role}|${c.me}|${c.runner}|${Object.entries(mods).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, m]) => `${id}:${identityOf(m)}`).join(',')}|${JSON.stringify(said)}|${JSON.stringify([...(c.rehearsed ?? [])].sort())}`;
  return [...cached(key, () => recordRunNow(mods, c, said))];
}
function recordRunNow(mods: Modules, c: GateCtx, said: { words?: Record<string, string>; ai?: Partial<Record<DutyId, { calls: number; chars: number }>> } = {}): KernelEvent[] {
  const b = bookOf(c.facts);
  const out: KernelEvent[] = [];
  const byDuty = new Map<DutyId, BookedProposal[]>();
  for (const p of b.proposals.values()) {
    const list = byDuty.get(p.duty) ?? [];
    list.push(p);
    byDuty.set(p.duty, list);
  }
  for (const m of Object.values(mods) as DutyModule[]) {
    const mode = modeOf(b, m.id);
    if (mode === 'off' || isStopped(b, m.id)) continue;
    const shadow = mode === 'shadow';
    const drafts = draftsNow(m, c);
    const all = byDuty.get(m.id) ?? [];
    const proposals = [...drafts.values()]
      .map((d) => toProposal(m.id, d, shadow, c.facts.workspace))
      .filter((p) => !b.proposals.has(p.id))
      .slice(0, PROPOSALS_PER_RUN)
      .map((q) => {
        const tried = needsTwin(DUTIES[m.id].actions[q.action]) ? c.rehearsed?.get(proposalId(m.id, q, false)) : undefined;
        const p = tried ? { ...q, rehearsal: tried } : q;
        const w = checkedWords({ words: said.words?.[p.id] }, p);
        return w ? { ...p, words: w } : p;
      });
    const withdrawn = all.filter((p) => p.status === 'waiting' && !drafts.has(p.id)).map((p) => p.id).slice(0, 200);
    const by = deskActor(m.id);
    const event = (body: object, key: string[]) => out.push(agentEvent(evtId('agent', m.id, (body as { type: string }).type, ...key), `_agent:${m.id}`, by, c.now, { ...body, duty: m.id }));
    if (proposals.length || withdrawn.length) event({ type: 'AGENT_PROPOSED', shadow, proposals, withdrawn, ...(said.ai?.[m.id]?.calls ? { ai: said.ai[m.id] } : {}) }, [...proposals, ...withdrawn.map((id) => ({ id }))].map((p) => p.id));
    const compared = all.flatMap((p) => {
      const r = p.shadow && !p.compared ? m.compare(p, c.facts) : null;
      return r ? [{ proposalId: p.id, agreed: r.agreed, did: r.did.slice(0, 200) }] : [];
    }).slice(0, 200);
    if (compared.length) event({ type: 'AGENT_COMPARED', items: compared }, compared.map((x) => x.proposalId));
    // the Checker looks at everything that waits, once per set of faults: a shadow answer is shown to nobody, so it waits too
    const looked = [...all.filter((p) => p.status === 'waiting' && drafts.has(p.id)), ...(shadow ? [] : proposals)]
      .map((p: Proposal & Pick<BookedProposal, 'checked'>) => ({ p, faults: faultsNow(p, m, c).filter((f) => f.by === 'rules') }))
      .filter(({ p, faults }) => faultKey(faults) !== faultKey(p.checked?.rules ?? []))
      .slice(0, 100);
    // one millisecond on, so that the log reads it after the proposals it is about
    if (looked.length) out.push(agentEvent(evtId('agent', m.id, 'AGENT_CHECKED', ...looked.map(({ p, faults }) => `${p.id}:${faultKey(faults)}`), c.now), `_agent:${m.id}`, CHECKER_ACTOR, c.now + 1, { type: 'AGENT_CHECKED', duty: m.id, by: 'rules', items: looked.map(({ p, faults }) => ({ proposalId: p.id, faults })) }));
    const outcomes = all.flatMap((p) => {
      const r = p.done && !p.outcome ? m.outcome(p, c.facts, p.done.at) : null;
      return r ? [{ proposalId: p.id, good: r.good, why: r.why.slice(0, 200) }] : [];
    }).slice(0, 200);
    if (outcomes.length) event({ type: 'AGENT_OUTCOME', items: outcomes }, outcomes.map((x) => x.proposalId));
  }
  return out;
}
/** Waiting proposals that may be carried out now with no person. Take one, write `doneEvents`, then ask again. */
export const aloneNow = (mods: Modules, c: GateCtx): BookedProposal[] =>
  [...bookOf(c.facts).proposals.values()].filter((p) => {
    const m = mods[p.duty];
    // cheap refusals first: most waiting proposals are not set to act alone,
    // and asking a duty what it would propose now is the expensive part
    return p.status === 'waiting' && m && !aloneErrors(p, c).length && draftsNow(m, c).has(p.id) && !checkerErrors(p, m, c).length;
  });

/** What carrying a proposal out writes. Throws with the reason when it may not be. */
export function doneEvents(id: string, alone: boolean, mods: Modules, c: GateCtx): KernelEvent[] {
  const b = bookOf(c.facts);
  const p = b.proposals.get(id);
  const m = p && mods[p.duty];
  if (!p || !m) throw new Error('No such proposal.');
  if (p.status !== 'waiting') throw new Error('This proposal is not waiting for a decision.');
  current(p, m, c);
  if (alone) {
    const no = [...aloneErrors(p, c), ...checkerErrors(p, m, c)];
    if (no.length) throw new Error(`A person must decide this. ${no.join(' ')}`);
  }
  const actor = alone ? deskActor(p.duty) : c.me;
  const allowed = DUTIES[p.duty].actions[p.action].effects;
  // worked out afresh, never from the cache: guardAgents re-works this same
  // document in `put`, and a duty whose effects change between calls must
  // be caught there as not what its own code writes now (#1618)
  const effects = m.effects(p, c.facts, { actor, at: c.now + 2 });
  for (const e of effects) {
    if (!allowed.includes(e.type)) throw new Error(`"${p.action}" may not write ${e.type}.`);
    if (e.actor !== actor || e.recordedAt !== c.now + 2) throw new Error('What it writes must carry who did it and when.');
    if (alone && !mayWriteAlone(e.type)) throw new Error(`${e.type} always needs a person.`);
  }
  if (alone && !same(m.effects(p, c.facts, { actor, at: c.now + 1002 }).map((e) => e.id), effects.map((e) => e.id))) throw new Error('Its event ids change with the time, so two runners could do the work twice. Use effectId.');
  const { by, at } = limitsOf(b, p.duty);
  return [
    agentEvent(evtId('agent', p.id, 'done'), p.id, actor, c.now + 1, { type: 'AGENT_DONE', proposalId: p.id, duty: p.duty, action: p.action, alone, moneyInr: p.moneyInr, effects: effects.map((e) => e.id), limits: bareLimits(limitsOf(b, p.duty)), ...(by ? { limitsSetBy: by } : {}), ...(at ? { limitsSetAt: at } : {}) }),
    ...effects,
  ];
}
/** A person's decision. Approving carries the proposal out as that person, with that person's own role. */
export function decideEvents(id: string, decision: Decision, reason: string | undefined, mods: Modules, c: GateCtx): KernelEvent[] {
  const p = bookOf(c.facts).proposals.get(id);
  // a shadow proposal is not named as one: a person is not told the agent has an answer
  if (!p || p.shadow) throw new Error('No such proposal.');
  if (p.status !== 'waiting') throw new Error('This proposal is not waiting for a decision.');
  const said = reason?.trim().slice(0, 300);
  const decided = agentEvent(evtId('agent', p.id, 'decided'), p.id, c.me, c.now, { type: 'AGENT_DECIDED', proposalId: p.id, duty: p.duty, decision, ...(said ? { reason: said } : {}) });
  return decision === 'approved' ? [decided, ...doneEvents(id, false, mods, c)] : [decided];
}

// ---------- settings ----------
const setting = (c: GateCtx, key: (string | number)[], body: object) => agentEvent(evtId('agent', ...key, c.now), '_agents', c.me, c.now, body);
export const modeEvent = (duty: DutyId, mode: AgentMode, c: GateCtx) => setting(c, ['mode', duty], { type: 'AGENT_MODE_SET', duty, mode });
export const limitsEvent = (duty: DutyId, limits: AgentLimits, c: GateCtx) => setting(c, ['limits', duty], { type: 'AGENT_LIMITS_SET', duty, limits });
export const stopEvent = (scope: StopScope, reason: string | undefined, c: GateCtx) => setting(c, ['stop', scope], { type: 'AGENT_STOPPED', scope, ...(reason?.trim() ? { reason: reason.trim().slice(0, 300) } : {}) });
export const resumeEvent = (scope: StopScope, c: GateCtx) => setting(c, ['resume', scope], { type: 'AGENT_RESUMED', scope });

// ---------- the check in `put` ----------
const OURS = new Set<string>(AGENT_EVENT_TYPES);
const ADMIN_SETTINGS = new Set(['AGENT_MODE_SET', 'AGENT_LIMITS_SET', 'AGENT_RESUMED']);
/** Whether a document needs `guardAgents`: it holds one of our events, or anything written by a desk. */
export const isAgentDoc = (events: readonly (KernelEvent | undefined)[]) => events.some((e) => !!e && (OURS.has(e.type) || isDesk(e.actor)));
export const dutiesIn = (events: readonly KernelEvent[]): DutyId[] => [...new Set(events.flatMap((e) => (OURS.has(e.type) && isDuty((e as { duty?: unknown }).duty) ? [(e as { duty: DutyId }).duty] : [])))];
/** The one check a stop needs on work that existed before the contract. Cheap: it runs on every write. */
export function guardStopped(events: readonly KernelEvent[], book: () => AgentBook): void {
  for (const e of events)
    for (const x of Object.values(EXISTING)) {
      if (!x.acts(e)) continue;
      if (isStopped(book(), x.id)) throw new Error(`${x.name} is stopped. An admin can start it again in the control room.`);
      if ((x.id === 'carrier.booking' || x.id === 'lead.room') && book().stops.has('checker')) throw new Error('The Checker is stopped, so a person decides this.');
    }
}
export function guardAgents(events: KernelEvent[], mods: Modules, now: GateCtx): void {
  if (!isAgentDoc(events)) return;
  const refuse = (why: string): never => {
    throw new Error(`Refused by the agents' gate: ${why}`);
  };
  if (now.role === 'viewer') refuse('viewers cannot run an agent or decide for one.');
  const ours = events.filter((e) => OURS.has(e.type));
  if (!ours.length) refuse('a desk writes only what one of its proposals allows.');
  // judged at the moment the document gives, which must be the present: a made-up time would empty the 24-hour window
  const when = Math.min(...ours.map((e) => e.recordedAt));
  if (!events.every((e) => Math.abs(e.recordedAt - now.now) < 5 * 60_000)) refuse('its time is not the present.');
  const c: GateCtx = { ...now, now: when };
  const must = (want: KernelEvent[]) => {
    if (!same([...events].sort(byId), [...want].sort(byId))) refuse('it is not what the agent’s own code would write now.');
  };
  const first = ours[0];
  if (ADMIN_SETTINGS.has(first.type) || first.type === 'AGENT_STOPPED') {
    if (events.length !== 1) refuse('a setting is changed on its own.');
    if (first.actor !== c.me || first.actor === 'system' || isDesk(first.actor)) refuse('a person changes a setting, as themselves.');
    if (ADMIN_SETTINGS.has(first.type) && c.role !== 'admin') refuse('only an admin changes a mode or a limit, or starts an agent again.');
    if (first.type === 'AGENT_MODE_SET') {
      const e = first as AgentEv<'AGENT_MODE_SET'>;
      if (!isDuty(e.duty) || !AGENT_MODES.includes(e.mode)) refuse('no such agent or mode.');
      must([modeEvent(e.duty, e.mode, c)]);
    } else if (first.type === 'AGENT_LIMITS_SET') {
      const e = first as AgentEv<'AGENT_LIMITS_SET'>;
      if (!isDuty(e.duty) || !validAgentLimits(e.limits)) refuse('a limit is an amount of zero or more.');
      must([limitsEvent(e.duty, bareLimits(e.limits), c)]);
    } else {
      const e = first as AgentEv<'AGENT_STOPPED' | 'AGENT_RESUMED'>;
      if (!isScope(e.scope)) refuse('no such agent.');
      must([e.type === 'AGENT_STOPPED' ? stopEvent(e.scope, e.reason, c) : resumeEvent(e.scope, c)]);
    }
    return;
  }
  if (first.type === 'AGENT_CHECKED' && first.by === 'ai' && events.length === 1) {
    // Claude's faults cannot be worked out again, and need not be: the event can only add a reason to wait
    const x = first.items?.[0];
    if (first.items?.length !== 1) refuse('one proposal at a time.');
    must([lookEvent(first.duty, x.proposalId, x.faults ?? [], first.ai!, c)]);
    return;
  }
  const done = ours.filter((e) => e.type === 'AGENT_DONE') as AgentEv<'AGENT_DONE'>[];
  const decided = ours.filter((e) => e.type === 'AGENT_DECIDED') as AgentEv<'AGENT_DECIDED'>[];
  if (done.length > 1 || decided.length > 1) refuse('one proposal at a time.');
  if (decided.length) {
    if (!['approved', 'changed', 'refused'].includes(decided[0].decision)) refuse('no such decision.');
    must(decideEvents(decided[0].proposalId, decided[0].decision, decided[0].reason, mods, c));
  } else if (done.length) {
    // `when` is the event's own time, one millisecond after the run it belongs to
    must(doneEvents(done[0].proposalId, true, mods, { ...c, now: when - 1 }));
  } else {
    // Claude's words are the one part not worked out again; `recordRun` drops any that bring in a number of their own
    const words: Record<string, string> = {};
    const ai: NonNullable<Parameters<typeof recordRun>[2]>['ai'] = {};
    for (const e of ours)
      if (e.type === 'AGENT_PROPOSED') {
        for (const p of e.proposals ?? []) if (typeof p?.words === 'string') words[p.id] = p.words;
        if (e.ai && Number.isFinite(e.ai.calls) && Number.isFinite(e.ai.chars) && e.ai.calls > 0 && e.ai.chars >= 0) ai[e.duty] = { calls: e.ai.calls, chars: e.ai.chars };
      }
    // a run in which only the Checker had news starts one millisecond after the run itself
    must(recordRun(mods, ours.every((e) => e.type === 'AGENT_CHECKED') ? { ...c, now: when - 1 } : c, { words, ai }));
  }
}
const byId = (a: KernelEvent, b: KernelEvent) => (a.id < b.id ? -1 : 1);
/** The role check for a document the gate has passed: a desk's own events carry the admin's limit instead of a role. */
export const personsEvents = (events: readonly KernelEvent[]) => events.filter((e) => !isDesk(e.actor));
export const needsAdmin = (duty: DutyId, action: string) => DUTIES[duty].actions[action]?.effects.some((t) => roleFor(t) === 'admin') ?? false;
