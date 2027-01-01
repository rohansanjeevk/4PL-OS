// settledStaging reads a growing log from where it stopped (#1543): the result must be the same as reading it in full.
import { ok, done } from './_ok';
import { settledStaging } from '../../src/kernel/agents/intakesettled';
import type { StagingItem } from '../../src/kernel/intake';
import type { KernelEvent } from '../../src/kernel/types';

let n = 0;
const at = (t: number) => ({ occurredAt: t, recordedAt: t, source: 'manual', aggregateId: '_agent:intake.post', shipmentId: '_agent:intake.post' });
const proposed = (pid: string, item: string, shadow = false) => ({ ...at(++n), id: `p${n}`, type: 'AGENT_PROPOSED', duty: 'intake.post', actor: 'desk:intake.post', shadow, withdrawn: [], proposals: [{ id: pid, action: 'post', target: { id: item } }] }) as unknown as KernelEvent;
const doneBy = (pid: string, by = 'ann') => ({ ...at(++n), id: `d${n}`, type: 'AGENT_DONE', duty: 'intake.post', actor: by, proposalId: pid, alone: false, effects: [`m${n}`] }) as unknown as KernelEvent;
const note = () => ({ ...at(++n), id: `n${n}`, type: 'NOTE_ADDED', actor: 'ann', text: 'x' }) as unknown as KernelEvent;
const staging = ['A', 'B', 'C', 'D'].map((id) => ({ id, status: 'pending', candidates: [], createdAt: 0 }) as unknown as StagingItem);
const view = (xs: StagingItem[]) => JSON.stringify(xs.map((s) => [s.id, s.status, s.postedAt ?? null, s.postedBy ?? null, s.postedEventIds ?? null]));
const full = (events: KernelEvent[]) => view(settledStaging(staging, [...events]));

const log: KernelEvent[] = [];
const steps: (() => KernelEvent[])[] = [
  () => [note()],
  () => [proposed('P1', 'A'), proposed('P2', 'B', true)],
  () => [doneBy('P1')],
  () => [doneBy('P2'), note()], // a shadow proposal posts nothing
  () => [proposed('P3', 'C')],
  () => [doneBy('P3', 'desk:intake.post'), doneBy('P1', 'bob')], // the first record of a proposal's work stands
];
let same = true;
for (const step of steps) {
  log.push(...step());
  if (view(settledStaging(staging, log)) !== full(log)) same = false;
}
ok('a log that grows is read from where it stopped, with the same result as a full read', same);
ok('posted items are as the log says', view(settledStaging(staging, log)) === JSON.stringify([['A', 'posted', 4, 'ann', ['m4']], ['B', 'pending', null, null, null], ['C', 'posted', 8, 'desk:intake.post', ['m8']], ['D', 'pending', null, null, null]]), view(settledStaging(staging, log)));

// a log changed in place where the last read stopped is read again in full
const other: KernelEvent[] = [proposed('Q1', 'D'), doneBy('Q1')];
settledStaging(staging, other);
other[other.length - 1] = note();
ok('a log whose last read event was replaced is read in full', view(settledStaging(staging, other)) === full(other));
other.length = 1;
ok('and so is one that got shorter', view(settledStaging(staging, other)) === full(other));
ok('an empty log posts nothing', view(settledStaging(staging, [])) === view(staging));

done();
