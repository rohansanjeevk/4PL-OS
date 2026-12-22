// Master data governance (#727): owners, proposed/approved/rejected changes with separation of
// duties, duplicate detection, validation rules, quality scores per domain and client with failing
// rules named, and the canonical-id merge: a sandbox duplicate carrier is detected, merged through
// an approval, leaves the lists, still resolves, and groups under the survivor.
import { ok, done } from './_ok';
import {
  canonicalMasterId, findDuplicates, masterRecords, practiceDuplicate, projectMasterGovernance,
  proposalErrors, proposalEvent, qualityScores, type MasterProposal, type MasterRecord,
} from '../../src/kernel/masterdata';
import { applyReference, canonicalRef, PARTIES, PARTY } from '../../src/kernel/ref';
import { projectReference } from '../../src/kernel/work';
import { dataQuality } from '../../src/kernel/dataquality';
import { masterDataCard } from '../../src/kernel/processhub';
import { TRACKS } from '../../src/kernel/lessons/index';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const ev = (body: object, at: number, actor = 'alice'): KernelEvent =>
  ({ id: `e${at}-${actor}`, aggregateId: '_masterdata', shipmentId: '_masterdata', occurredAt: at, recordedAt: at, source: 'manual', actor, ...body } as KernelEvent);

const merge: MasterProposal = {
  id: 'mg-1', domain: 'parties', kind: 'merge', recordId: 'DLV-DUP', recordName: 'Delhivery Pvt Ltd',
  recordKind: 'carrier', canonicalId: 'DLV', canonicalName: 'Delhivery',
  reason: 'Same code DLV; duplicate from a spreadsheet import.', simulated: true,
};

// validation
ok('a merge into itself is refused', proposalErrors({ ...merge, canonicalId: 'DLV-DUP' }).length > 0);
ok('a proposal without a reason is refused', proposalErrors({ ...merge, reason: ' ' }).some((e) => e.includes('why')));
ok('a sound proposal passes', proposalEvent(merge).proposal.id === 'mg-1');

// approval workflow: separation of duties, one decision, rejection changes nothing
const proposed = ev(proposalEvent(merge), 1, 'alice');
const selfApprove = ev({ type: 'MASTER_CHANGE_DECIDED', proposalId: 'mg-1', decision: 'approved' }, 2, 'alice');
let gov = projectMasterGovernance([proposed, selfApprove]);
ok('the proposer cannot approve their own proposal', gov.proposals[0].status === 'proposed' && gov.merges.length === 0 && gov.refusedDecisions[0].why.includes('proposer'));
gov = projectMasterGovernance([proposed, ev({ type: 'MASTER_CHANGE_DECIDED', proposalId: 'mg-1', decision: 'rejected' }, 2, 'bob')]);
ok('a rejection by another admin decides it and merges nothing', gov.proposals[0].status === 'rejected' && gov.merges.length === 0);
const approved = ev({ type: 'MASTER_CHANGE_DECIDED', proposalId: 'mg-1', decision: 'approved' }, 3, 'bob');
gov = projectMasterGovernance([proposed, approved, ev({ type: 'MASTER_CHANGE_DECIDED', proposalId: 'mg-1', decision: 'rejected' }, 4, 'carol')]);
ok('approval by another admin merges, and a second decision is refused',
  gov.proposals[0].status === 'approved' && gov.merges.length === 1 && gov.merges[0].fromId === 'DLV-DUP' && gov.merges[0].toId === 'DLV' && gov.refusedDecisions.some((r) => r.why === 'already decided'));
ok('canonical id follows the merge', canonicalMasterId(gov.merges, 'parties', 'DLV-DUP', 'carrier') === 'DLV');
ok('a client with the same id is a different record', canonicalMasterId(gov.merges, 'parties', 'DLV-DUP', 'client') === 'DLV-DUP');

// a merge cycle is refused at decision time
const back: MasterProposal = { ...merge, id: 'mg-2', recordId: 'DLV', canonicalId: 'DLV-DUP' };
gov = projectMasterGovernance([proposed, approved, ev(proposalEvent(back), 5, 'alice'), ev({ type: 'MASTER_CHANGE_DECIDED', proposalId: 'mg-2', decision: 'approved' }, 6, 'bob')]);
ok('a merge that would form a cycle is refused', gov.merges.length === 1 && gov.refusedDecisions.some((r) => r.why.includes('cycle')));

// owners
gov = projectMasterGovernance([
  ev({ type: 'MASTER_OWNER_SET', domain: 'parties', owner: 'Priya' }, 1, 'alice'),
  ev({ type: 'MASTER_OWNER_SET', domain: 'places', owner: 'Sam' }, 2, 'alice'),
  ev({ type: 'MASTER_OWNER_SET', domain: 'places', owner: null }, 3, 'alice'),
]);
ok('owners are kept per domain and can be cleared', gov.owners.get('parties')?.owner === 'Priya' && !gov.owners.has('places'));

// direct writes are listed for review, system writes are not
gov = projectMasterGovernance([
  ev({ type: 'REF_PARTY_SET', party: { id: 'X1', name: 'Xpress', kind: 'road', code: 'X1', feed: 'Email' } }, 1, 'alice'),
  ev({ type: 'REF_PARTY_SET', party: { id: 'X2', name: 'Sim Co', kind: 'road', code: 'X2', feed: 'Email' } }, 2, 'system'),
]);
ok('direct master-data writes by a person are listed, system writes are not',
  gov.directWrites.length === 1 && gov.directWrites[0].what.includes('Xpress'));

// the sandbox done-when: a duplicate carrier is detected and merged through an approval
const base = PARTIES.find((p) => p.id === 'DLV')!;
const dup = practiceDuplicate(base);
const records = masterRecords({
  places: [], parties: [base, dup], clients: [], items: [], rateCards: [], clientRates: [], contracts: [],
  merges: [], retired: new Set(),
});
const dups = findDuplicates(records);
ok('the sandbox duplicate carrier is detected, same code and name', dups.length === 1 && dups[0].confidence === 1 && dups[0].reasons.some((r) => r.includes('same code')));
let scores = qualityScores(records, new Map(), dups);
const partiesScore = scores.domains.find((d) => d.domain === 'parties')!;
ok('the quality score shows the failing rules, duplicate and missing owner among them',
  partiesScore.score != null && partiesScore.score < 100 &&
  partiesScore.failing.some((f) => f.ruleId === 'duplicate') &&
  partiesScore.failing.some((f) => f.ruleId === 'domain-owner') &&
  partiesScore.failing.some((f) => f.ruleId === 'tax-id'));
ok('an empty domain has no score, never a fake 100', scores.domains.find((d) => d.domain === 'items')!.score === null);

// after the approved merge the duplicate is gone from governance records and the score recovers
const mergedGov = projectMasterGovernance([proposed, approved]);
const after = masterRecords({
  places: [], parties: [base, dup], clients: [], items: [], rateCards: [], clientRates: [], contracts: [],
  merges: mergedGov.merges, retired: mergedGov.retired,
});
ok('after approval only the canonical carrier remains', after.length === 1 && after[0].id === 'DLV' && findDuplicates(after).length === 0);

// canonical id in the reference lists: not offered, still resolvable, grouping reads the survivor
const refEvents: KernelEvent[] = [
  ev({ type: 'REF_PARTY_SET', party: dup }, 1, 'alice'),
  proposed, approved,
];
applyReference(projectReference(refEvents), true);
ok('the duplicate leaves the offered carrier list', !PARTIES.some((p) => p.id === 'DLV-DUP'));
ok('the duplicate id still resolves to the canonical carrier', PARTY['DLV-DUP']?.id === 'DLV' && canonicalRef('party', 'DLV-DUP') === 'DLV');
ok('an unmerged id is its own canonical id', canonicalRef('party', 'TCI') === 'TCI');

// historical legs under the duplicate group under the canonical carrier in data quality
const now = Date.UTC(2026, 11, 22);
const ship = {
  id: 'S1', plan: { clientId: 'KES' }, actualDelivery: now - 864e5,
  legs: [{
    seq: 1, partyId: 'DLV-DUP',
    milestones: [
      { code: 'PICKED_UP', plannedAt: now - 2 * 864e5, act: now - 2 * 864e5 },
      { code: 'DELIVERED', plannedAt: now - 864e5, act: now - 864e5 },
    ],
  }],
  events: [],
} as unknown as ShipmentState;
const dq = dataQuality([ship], now);
ok('data quality counts the duplicate leg under the canonical carrier',
  dq.carrier.length === 1 && dq.carrier[0].key === 'DLV');
applyReference({ clients: [], parties: [], locations: [], lanes: [] }, true); // restore for other tests
ok('aliases clear when the reference lists are rebuilt', canonicalRef('party', 'DLV-DUP') === 'DLV-DUP');

// duplicates: name-only is a candidate, different kinds never pair
const rec = (over: Partial<MasterRecord>): MasterRecord => ({ domain: 'parties', id: 'A', name: 'Acme', kind: 'road', code: 'A', feed: 'Email', ...over });
ok('legal suffixes do not hide a duplicate', findDuplicates([rec({}), rec({ id: 'B', name: 'Acme Pvt Ltd', code: 'B' })]).length === 1);
ok('a client and a carrier with one name are not a pair', findDuplicates([rec({}), rec({ id: 'B', kind: 'client' })]).length === 0);
ok('unrelated records are not duplicates', findDuplicates([rec({}), rec({ id: 'B', name: 'Zephyr Lines', code: 'Z' })]).length === 0);

// quality per client, failing rules named
const clientRecords: MasterRecord[] = [
  { domain: 'parties', id: 'KES', name: 'Kestrel', kind: 'client', code: 'Kestrel', clientId: 'KES', country: 'IN' },
  { domain: 'contracts', id: 'KES', name: 'Contract for KES', clientId: 'KES', renewalAt: now },
  { domain: 'items', id: 'KES-1', name: 'Fridge', clientId: 'KES', description: 'Fridge', hasSize: true, grossKg: 40 },
];
scores = qualityScores(clientRecords, new Map(), []);
const kes = scores.clients.find((c) => c.clientId === 'KES')!;
ok('quality is scored per client with its failing rules',
  kes.records === 3 && kes.score != null && kes.score < 100 &&
  kes.failing.some((f) => f.ruleId === 'tax-id') && kes.failing.some((f) => f.ruleId === 'notice'));

// validation rules bite where they should
const place: MasterRecord = { domain: 'places', id: 'X', name: 'Nowhere', code: 'X', country: 'IND', lat: 0, lon: 0, tz: 'IST' };
scores = qualityScores([place], new Map([['places', { owner: 'Sam' }]]), []);
const places = scores.domains.find((d) => d.domain === 'places')!;
ok('a bad place fails country, position and time zone by name',
  ['country', 'position', 'tz'].every((r) => places.failing.some((f) => f.ruleId === r)) && !places.failing.some((f) => f.ruleId === 'domain-owner'));

// hub card (#728) and Academy lessons exist in the same slice
const card = masterDataCard('1 proposal waiting', true);
ok('the processes-hub card names stages, framework, Academy track and health',
  card.issue === 727 && card.stages.length >= 5 && card.academyTrack === 'admin' && card.health.includes('waiting') && card.attention);
const admin = TRACKS.find((t) => t.id === 'admin')!;
ok('the Academy teaches the merge and the quality score',
  admin.lessons.some((l) => l.id === 'ad-governance-duplicate') && admin.lessons.some((l) => l.id === 'ad-governance-quality'));

done();
