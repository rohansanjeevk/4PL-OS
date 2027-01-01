import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, LOCATIONS, PARTIES } from '@/kernel/ref';
import { projectProducts } from '@/kernel/product';
import {
  MASTER_DOMAINS, MASTER_DOMAIN_LABEL, filterProposals, findDuplicates, masterRecords, practiceDuplicate,
  projectMasterGovernance, proposalEvent, qualityScores,
  type DuplicatePair, type MasterDomain, type MasterProposal, type ProposalQueue,
} from '@/kernel/masterdata';
import { Btn, cx, Intro } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

// Master data governance (#727): owners, quality scores with the failing rules named, likely
// duplicates, and the propose → approve queue. A merge approved here records a canonical id; the
// duplicate leaves the lists, its history stays, and grouping counts it under the survivor.
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const day = (at: number) => new Date(at).toISOString().slice(0, 10);

export function MasterGovernance() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [ownerDraft, setOwnerDraft] = useState<Partial<Record<MasterDomain, string>>>({});
  const [queue, setQueue] = useState<ProposalQueue>('all');
  const gov = useMemo(() => projectMasterGovernance(k.events), [k.events]);
  const records = useMemo(
    () =>
      masterRecords({
        places: LOCATIONS, parties: PARTIES, clients: CLIENTS,
        items: [...projectProducts(k.events, k.canSimulate).items.values()],
        rateCards: [...k.rateCards.values()], clientRates: k.clientRates,
        contracts: [...k.clientContracts.values()], merges: gov.merges, retired: gov.retired,
      }),
    [k.events, k.canSimulate, k.rateCards, k.clientRates, k.clientContracts, gov],
  );
  const duplicates = useMemo(() => findDuplicates(records), [records]);
  const scores = useMemo(() => qualityScores(records, gov.owners, duplicates), [records, gov.owners, duplicates]);
  const waiting = filterProposals(gov.proposals, 'waiting');
  const queueOptions: readonly QueueOption<ProposalQueue>[] = (
    [
      ['waiting', 'Waiting for a decision', 'Queue: change proposals waiting for a decision'],
      ['decided', 'Decided', 'Queue: decided change proposals'],
      ['approved', 'Approved', 'Queue: approved change proposals'],
      ['rejected', 'Rejected', 'Queue: rejected change proposals'],
      ['all', 'All proposals', 'Queue: every change proposal'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterProposals(gov.proposals, v).length]);
  const shown = queueShown(gov.proposals, filterProposals(gov.proposals, queue), queueOptions.map((o) => o[3]));
  const canDecide = k.canWrite && k.can('MASTER_CHANGE_DECIDED');
  const canPropose = k.canWrite && k.can('MASTER_CHANGE_PROPOSED');

  const proposeMerge = async (d: DuplicatePair, keep: 'a' | 'b') => {
    const dup = keep === 'a' ? d.b : d.a;
    const canonical = keep === 'a' ? d.a : d.b;
    const proposal: MasterProposal = {
      id: `mg-${Date.now().toString(36)}-${dup.id}`,
      domain: d.domain, kind: 'merge', recordId: dup.id, recordName: dup.name,
      recordKind: d.domain === 'parties' ? (dup.kind === 'client' ? 'client' : 'carrier') : undefined,
      canonicalId: canonical.id, canonicalName: canonical.name,
      reason: `Likely duplicate: ${d.reasons.join('; ')}. Keep ${canonical.name} (${canonical.id}) as the canonical record.`,
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    try {
      await k.record({ ...proposalEvent(proposal) } as Record<string, unknown> & { type: string }, 'masterdata', proposal.id);
      setMsg(`Merge proposed: ${dup.name} into ${canonical.name}. Another admin approves it below; you cannot approve your own proposal.`);
    } catch (e) {
      setMsg(String(e instanceof Error ? e.message : e));
    }
  };
  const decide = async (proposalId: string, decision: 'approved' | 'rejected') => {
    await k.record({ type: 'MASTER_CHANGE_DECIDED', proposalId, decision }, 'masterdata', `${proposalId}:${decision}:${Date.now()}`);
    setMsg(decision === 'approved' ? 'Approved. The duplicate now counts under the canonical record; its history is unchanged.' : 'Rejected. Nothing changed.');
  };
  const saveOwner = async (domain: MasterDomain) => {
    const owner = (ownerDraft[domain] ?? '').trim();
    await k.record({ type: 'MASTER_OWNER_SET', domain, owner: owner || null }, 'masterdata', `owner:${domain}:${Date.now()}`);
    setMsg(owner ? `${MASTER_DOMAIN_LABEL[domain]} owner: ${owner}.` : `${MASTER_DOMAIN_LABEL[domain]} owner cleared.`);
  };
  const addPracticeDuplicate = async () => {
    const base = PARTIES.find((p) => p.kind === 'road' && !PARTIES.some((x) => x.id === `${p.id}-DUP`));
    if (!base) { setMsg('A practice duplicate is already on file. Find it under likely duplicates below.'); return; }
    await k.saveParty(practiceDuplicate(base));
    setMsg(`Practice duplicate added in the sandbox: ${base.name} Pvt Ltd (${base.id}-DUP), same code ${base.code}. It is detected below; propose the merge, then a second admin approves it.`);
  };

  return (
    <div className="px-4 py-3 text-[12.5px]">
      <h2 className="text-[14px] font-semibold">Governance</h2>
      <Intro className="mt-1 max-w-[95ch] text-muted" more={<>Duplicates are merged through an approval — the proposer cannot approve their own change — under one canonical id: the duplicate leaves the lists, history that named it stays as written, and scorecards count it under the survivor. Direct edits elsewhere in master data stay admin-only and are listed below for review, so the queue is not bypassed silently.</>}>
        Every planning module trusts this data, so each domain has a named owner, validation rules and a quality score with its failing rules listed. {k.workspace === 'sandbox' && ' You are in the sandbox: practice data only.'}
      </Intro>
      {msg && <p role="status" className="mt-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">{msg}</p>}
      {k.canSimulate && (
        <div className="mt-2">
          <Btn kind="line" disabled={!k.canWrite || !k.can('REF_PARTY_SET')} onClick={addPracticeDuplicate}>
            Add a practice duplicate carrier (sandbox)
          </Btn>
        </div>
      )}

      <h3 className="mt-4 font-semibold">Quality by domain</h3>
      <div className="mt-1 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {scores.domains.map((d) => (
          <section key={d.domain} className="rounded-[4px] border border-line bg-raise p-3" aria-label={`${MASTER_DOMAIN_LABEL[d.domain]} quality`}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{MASTER_DOMAIN_LABEL[d.domain]}</span>
              <span className="tnum text-[16px] font-semibold">{d.score == null ? '—' : d.score}</span>
            </div>
            <p className="text-muted">
              {d.records} record{d.records === 1 ? '' : 's'}
              {d.score == null ? ' · no score until records exist' : ' · score out of 100, one check per rule per record'}
              {d.duplicates ? ` · ${d.duplicates} likely duplicate pair${d.duplicates === 1 ? '' : 's'}` : ''}
            </p>
            <p className="mt-1">Owner: {d.owner ?? <span className="text-muted">nobody named yet</span>}</p>
            {k.can('MASTER_OWNER_SET') && k.canWrite && (
              <div className="mt-1 flex gap-1">
                <input
                  aria-label={`Owner of ${MASTER_DOMAIN_LABEL[d.domain]}`}
                  className={cx(field, 'min-w-0 flex-1')}
                  placeholder="Name the owner"
                  value={ownerDraft[d.domain] ?? d.owner ?? ''}
                  onChange={(e) => setOwnerDraft((s) => ({ ...s, [d.domain]: e.target.value }))}
                />
                <Btn kind="line" onClick={() => saveOwner(d.domain)}>Save owner</Btn>
              </div>
            )}
            {d.failing.length > 0 && (
              <ul className="mt-2 space-y-1">
                {d.failing.map((f) => (
                  <li key={f.ruleId}>
                    <span className="font-medium">Failing: {f.label}</span> <span className="text-muted">({f.count})</span>
                    <span className="block text-muted">{f.records.join(', ')}{f.count > f.records.length ? ', …' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {scores.clients.length > 0 && (
        <>
          <h3 className="mt-4 font-semibold">Quality by client</h3>
          <ul className="mt-1 space-y-1">
            {scores.clients.map((c) => (
              <li key={c.clientId} className="rounded-[4px] border border-line bg-raise px-2 py-1.5">
                <span className="font-medium">{CLIENTS.find((x) => x.id === c.clientId)?.name ?? c.clientId}</span>{' '}
                <span className="tnum">{c.score ?? '—'}</span> <span className="text-muted">over {c.records} records</span>
                {c.failing.length > 0 && (
                  <span className="block text-muted">
                    Failing: {c.failing.map((f) => `${f.label} (${f.count}: ${f.records.join(', ')})`).join('; ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="mt-4 font-semibold">Likely duplicates ({duplicates.length})</h3>
      {duplicates.length === 0 ? (
        <p className="mt-1 text-muted">None detected. Same code or tax id is a certain match; a name-only match is a candidate a person confirms — nothing merges itself.</p>
      ) : (
        <ul className="mt-1 space-y-1">
          {duplicates.slice(0, 30).map((d) => (
            <li key={`${d.domain}:${d.a.id}:${d.b.id}`} className="flex flex-wrap items-center gap-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">
              <span>
                <strong>{d.a.name}</strong> ({d.a.id}) and <strong>{d.b.name}</strong> ({d.b.id}) — {MASTER_DOMAIN_LABEL[d.domain].toLowerCase()}: {d.reasons.join('; ')}
              </span>
              <Btn kind="line" disabled={!canPropose} title={canPropose ? undefined : 'Needs a contributor or admin'} onClick={() => proposeMerge(d, 'a')}>
                Propose keeping {d.a.name}
              </Btn>
              <Btn kind="line" disabled={!canPropose} onClick={() => proposeMerge(d, 'b')}>
                Propose keeping {d.b.name}
              </Btn>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 font-semibold">Change proposals ({waiting.length} waiting)</h3>
      {gov.proposals.length === 0 ? (
        <p className="mt-1 text-muted">No proposals yet. Propose a merge from a likely duplicate above.</p>
      ) : (
        <>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={gov.proposals.length} shown={shown.length} groupLabel="Filter change proposals by queue" countTestId="proposal-queue-count" className="mt-1" />
          {!shown.length && <p className="mt-2 text-muted">No proposals in this queue.</p>}
        <ul className="mt-1 space-y-1">
          {shown.map((p) => (
            <li key={p.proposal.id} className="rounded-[4px] border border-line bg-raise px-2 py-1.5">
              <span className="font-medium">
                {p.proposal.kind === 'merge'
                  ? `Merge ${p.proposal.recordName ?? p.proposal.recordId} (${p.proposal.recordId}) into ${p.proposal.canonicalName ?? p.proposal.canonicalId} (${p.proposal.canonicalId})`
                  : `Retire ${p.proposal.recordName ?? p.proposal.recordId} (${p.proposal.recordId})`}
              </span>{' '}
              <span className="text-muted">
                {MASTER_DOMAIN_LABEL[p.proposal.domain]} · {p.status} · proposed by {k.nameOf(p.proposedBy)} on {day(p.proposedAt)}
                {p.decidedBy ? ` · decided by ${k.nameOf(p.decidedBy)} on ${day(p.decidedAt!)}` : ''}
                {p.proposal.simulated ? ' · practice data' : ''}
              </span>
              <span className="block text-muted">{p.proposal.reason}</span>
              {p.status === 'proposed' && (
                <span className="mt-1 flex gap-1">
                  <Btn
                    kind="solid"
                    disabled={!canDecide || p.proposedBy === k.me}
                    title={p.proposedBy === k.me ? 'You proposed this: another admin must decide it' : canDecide ? undefined : 'Needs an admin'}
                    onClick={() => decide(p.proposal.id, 'approved')}
                  >
                    Approve
                  </Btn>
                  <Btn kind="line" disabled={!canDecide || p.proposedBy === k.me} onClick={() => decide(p.proposal.id, 'rejected')}>
                    Reject
                  </Btn>
                  {p.proposedBy === k.me && <span className="self-center text-muted">Waiting for another admin: the proposer cannot decide.</span>}
                </span>
              )}
            </li>
          ))}
        </ul>
        </>
      )}
      {gov.merges.length > 0 && (
        <p className="mt-2 text-muted">
          Merged under a canonical id: {gov.merges.map((m) => `${m.fromId} → ${m.toId}`).join(', ')}. Historical shipments,
          invoices and scorecards keep the id they were written with and count under the survivor. A rate merged into one
          for another carrier, client or lane is not followed: both stay on file.
        </p>
      )}
      {gov.refusedDecisions.length > 0 && (
        <p className="mt-1 text-muted">
          Decisions refused by the rules: {gov.refusedDecisions.map((r) => `${r.proposalId} (${r.why})`).join('; ')}.
        </p>
      )}

      <h3 className="mt-4 font-semibold">Recent direct writes, for review</h3>
      {gov.directWrites.length === 0 ? (
        <p className="mt-1 text-muted">None by a person in this workspace yet.</p>
      ) : (
        <ul className="mt-1 space-y-0.5 text-muted">
          {gov.directWrites.slice(0, 10).map((w, i) => (
            <li key={`${w.at}:${i}`}>{day(w.at)} · {w.what} · by {k.nameOf(w.by)} (direct admin write, not through a proposal)</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-muted">
        Domains: {MASTER_DOMAINS.map((d) => MASTER_DOMAIN_LABEL[d]).join(', ')}. A merged item, rate or contract leaves its
        own screen too, and load plans, invoice checks and client billing read the record that stayed. Merging two carriers
        makes their rate cards for a lane one card, and merging two clients makes their contracts one: the record you keep
        sets the terms, and the duplicate’s card prices only legs from dates the kept card does not cover.
      </p>
    </div>
  );
}
