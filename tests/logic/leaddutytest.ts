// #1182: the Tower lead's duty on the common contract, over the practice case: a stale status, a false delay and a real one.
import { ok, done } from './_ok';
import { LEAD_EXCEPTIONS, actionOf } from '../../src/kernel/agents/lead';
import { makeFacts, toProposal, type AgentFacts, type Proposal } from '../../src/kernel/agents/contract';
import { DUTIES } from '../../src/kernel/agents/registry';
import { leadThree } from '../../src/kernel/lessons/leadcases';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import type { KernelEvent } from '../../src/kernel/types';

const H = 3600_000;
for (const now of [Date.UTC(2026, 11, 20, 8), Date.UTC(2026, 11, 21, 19, 40), Date.UTC(2027, 1, 3, 2, 5)]) {
  const day = new Date(now).toISOString().slice(0, 16);
  const c = leadThree({ learner: 'u', lessonId: 'l', attempt: 1, now });
  const facts = (extra: KernelEvent[] = [], t = now): AgentFacts => {
    const events = [...c.events, ...extra];
    const ships = project(events, t);
    return makeFacts({ events, shipments: ships, exceptions: deriveExceptions(ships, events, t), staging: [], incidents: [], workspace: 'sandbox' });
  };
  const f = facts();
  const policy = { mode: 'shadow' as const, limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } };
  const drafts = LEAD_EXCEPTIONS.propose(f, now, policy);
  const of = (id: string | number, fs = f, t = now) => LEAD_EXCEPTIONS.propose(fs, t, policy).find((d) => d.target.id === id);
  const p = (id: string | number, shadow = false): Proposal => toProposal('lead.exceptions', of(id)!, shadow, 'sandbox');
  ok(`${day}: the stale status is chased`, of(c.facts.staleExc)?.action === 'chase', JSON.stringify(drafts.map((d) => [d.target.id, d.action])));
  ok(`${day}: the false delay is cleared on the broker's record`, of(c.facts.heldExc)?.action === 'clear' && of(c.facts.heldExc)!.evidence[0].source === 'customs filing');
  ok(`${day}: the real one goes to a person with a cause, evidence and a decision`, of(c.facts.realExc)?.action === 'brief' && !!of(c.facts.realExc)!.params?.cause && !!of(c.facts.realExc)!.params?.decide && of(c.facts.realExc)!.evidence.length > 1);
  ok(`${day}: what needs a person is first`, drafts[0].action === 'brief');
  ok(`${day}: nothing costs money, contacts anyone or lacks evidence`, drafts.every((d) => d.moneyInr === 0 && d.contacts === 'none' && d.evidence.length > 0));

  // the same facts an hour later are not a new proposal
  const later = facts([], now + 60_000);
  ok(`${day}: a minute later the same facts give the same keys`, [c.facts.staleExc, c.facts.heldExc, c.facts.realExc].every((id) => of(id, later, now + 60_000)?.key === of(id)!.key));

  // carrying them out
  const by = { actor: 'me', at: now + 60_000 };
  const all = [c.facts.staleExc, c.facts.heldExc, c.facts.realExc].map((id) => ({ d: of(id)!, evs: LEAD_EXCEPTIONS.effects(p(id), later, by) }));
  ok(`${day}: only event types the registry allows`, all.every(({ d, evs }) => evs.every((e) => (DUTIES['lead.exceptions'].actions[d.action].effects as string[]).includes(e.type))), all.map((a) => a.evs.map((e) => e.type).join()).join('|'));
  const cleared = facts(all[1].evs, now + 120_000);
  const x = cleared.exceptions.find((v) => v.id === c.facts.heldExc);
  ok(`${day}: once the step is recorded the rule clears it, and the reason stays on it`, x?.state === 'cleared' && /simulated broker/.test(x.comments[0]?.text ?? ''), JSON.stringify(x));
  ok(`${day}: the chase is a draft: nothing is sent`, all[0].evs.length === 1 && all[0].evs[0].type === 'OUTREACH_DRAFTED');
  ok(`${day}: a drafted chase is not proposed again`, !of(c.facts.staleExc, facts(all[0].evs, now + 120_000), now + 120_000));
  ok(`${day}: a brief writes nothing`, all[2].evs.length === 0);
  ok(`${day}: done twice, it writes the same ids`, JSON.stringify(LEAD_EXCEPTIONS.effects(p(c.facts.heldExc), later, by).map((e) => e.id)) === JSON.stringify(all[1].evs.map((e) => e.id)));
  ok(`${day}: a proposal whose exception has gone writes nothing`, LEAD_EXCEPTIONS.effects(p(c.facts.heldExc), cleared, by).length === 0);

  // shadow: compared with what a person did
  const base = (sid: string | number, t: number) => ({ aggregateId: String(sid), shipmentId: String(sid), occurredAt: t, recordedAt: t, source: 'manual', actor: 'priya' });
  const shadow = [c.facts.heldExc, c.facts.realExc].map((id) => p(id, true));
  const raised = { ...base('_agents', now), id: 'ap', actor: 'system', type: 'AGENT_PROPOSED', duty: 'lead.exceptions', shadow: true, proposals: shadow, withdrawn: [] } as unknown as KernelEvent;
  const resolve = (id: string | number, sid: string | number, reason: string) => ({ ...base(sid, now + H), id: `r-${id}`, type: 'EXC_RESOLVE', exceptionId: id, reason }) as KernelEvent;
  const cmp = (q: Proposal, e: KernelEvent[]) => LEAD_EXCEPTIONS.compare(q, facts([raised, ...e], now + 2 * H));
  ok(`${day}: nothing to compare until a person has decided`, cmp(shadow[0], []) === null && cmp(shadow[1], [{ ...base(c.facts.shipmentId, now + H), id: 'a', type: 'EXC_ACK', exceptionId: c.facts.realExc } as KernelEvent]) === null);
  ok(`${day}: a person who closed the false delay as corrected data agreed`, cmp(shadow[0], [resolve(c.facts.heldExc, c.facts.heldId, 'DATA_CORRECTED')])?.agreed === true);
  ok(`${day}: a person who told the client about it did not`, cmp(shadow[0], [resolve(c.facts.heldExc, c.facts.heldId, 'CLIENT_INFORMED')])?.agreed === false);
  ok(`${day}: a person who worked the real delay agreed it needed one; one who waved it away did not`, cmp(shadow[1], [resolve(c.facts.realExc, c.facts.shipmentId, 'REROUTED')])?.agreed === true && cmp(shadow[1], [resolve(c.facts.realExc, c.facts.shipmentId, 'NO_ACTION_NEEDED')])?.agreed === false);

  // how it turned out
  const a = actionOf(p(c.facts.heldExc));
  const carrier = (h: number) => ({ ...base(c.facts.heldId, now + 3 * H), id: 'late', source: 'edi', actor: 'edi', type: 'MILESTONE', classifier: 'ACT', code: 'CUSTOMS_CLEARED', legSeq: a.kind === 'record-step' ? a.step.legSeq : 0, at: now - (22 - h) * H, locationId: 'FRA' }) as KernelEvent;
  const out = (h: number) => LEAD_EXCEPTIONS.outcome(p(c.facts.heldExc), facts([...all[1].evs, carrier(h)], now + 4 * H), by.at);
  ok(`${day}: the carrier's own time later bears it out or does not`, out(1)?.good === true && out(9)?.good === false);
  ok(`${day}: with nothing since, the outcome is not known`, LEAD_EXCEPTIONS.outcome(p(c.facts.heldExc), facts(all[1].evs, now + 4 * H), by.at) === null);
}
done();
