// Practice handling for the sandbox (#547, #2123): how each practice colleague plausibly worked the
// exceptions practice history closed, recorded as simulated events. Split from knowhow.ts so the kernel's
// sandbox seeding does not download the case-mining and playbook-draft code on the first screen; only the
// Know-how screens show that. Deterministic, so running it twice adds nothing.
import type { KernelEvent } from './types';
import { evtId, hash, H } from './ids';
import { playbookFor } from './playbooks';
import { creditTo, PRACTICE_TEAM } from './workloadseam';

type Ev = { id: string; type: string; actor: string; recordedAt: number; shipmentId: string; source?: string } & Record<string, unknown>;

// ---------- practice handling for the sandbox ----------
type Style = { steps: 'all' | 'first2' | 'first' | 'none'; note: number; handoff: number; reopen: number; skip: number };
/** How each practice colleague tends to work: who follows the playbook, who hands on, how often a case comes back. */
export const PRACTICE_STYLE: Record<string, Style> = {
  'practice:asha': { steps: 'all', note: 0.9, handoff: 0.05, reopen: 0.04, skip: 0.08 },
  'practice:nisha': { steps: 'all', note: 0.85, handoff: 0.05, reopen: 0.06, skip: 0.1 },
  'practice:meera': { steps: 'first2', note: 0.6, handoff: 0.1, reopen: 0.12, skip: 0.15 },
  'practice:dev': { steps: 'first', note: 0.2, handoff: 0.1, reopen: 0.35, skip: 0.5 },
  'practice:kabir': { steps: 'first', note: 0.3, handoff: 0.6, reopen: 0.3, skip: 0.3 },
  'practice:arjun': { steps: 'none', note: 0.1, handoff: 0.1, reopen: 0.4, skip: 1 },
};
const unit = (s: string) => parseInt(hash(s).slice(-5), 36) / 36 ** 5;
/** The first id this generator writes for an exception: present means it has already run for that exception. */
export const practiceMark = (excId: string) => evtId('sim', excId, 'KH', 0);

/**
 * Sandbox only. For exceptions closed by practice history (the simulator's resolutions), record how each practice
 * colleague plausibly worked them: playbook steps ticked, notes, hand-offs and, for some, the case coming back and
 * being resolved again. Deterministic, so running it twice adds nothing. The evidence it makes is simulated.
 */
export function practiceHandling(events: readonly KernelEvent[] | readonly Ev[], now: number): KernelEvent[] {
  const evs = events as readonly Ev[];
  const has = new Set(evs.map((e) => e.id));
  const first = new Map<string, { res?: Ev; ack?: Ev }>();
  const touched = new Set<string>();
  for (const e of evs) {
    const x = typeof e.exceptionId === 'string' ? e.exceptionId : null;
    if (!x) continue;
    if (e.actor !== 'sim') touched.add(x); // a person worked it: leave it alone
    if (e.actor !== 'sim' || (e.type !== 'EXC_RESOLVE' && e.type !== 'EXC_ACK')) continue;
    const f = first.get(x) ?? first.set(x, {}).get(x)!;
    if (e.type === 'EXC_RESOLVE') {
      if (!f.res || e.recordedAt < f.res.recordedAt) f.res = e;
    } else if (!f.ack || e.recordedAt < f.ack.recordedAt) f.ack = e;
  }
  const out: KernelEvent[] = [];
  for (const [x, { res, ack }] of first) {
    if (!res || touched.has(x) || has.has(practiceMark(x))) continue;
    const parts = x.split(':');
    const rule = parts[parts.length - 2];
    const resolvedAt = res.recordedAt;
    const openedAt = Math.min(ack?.recordedAt ?? resolvedAt - 2 * H, resolvedAt - 0.5 * H);
    const who = creditTo(x, 'sim', resolvedAt, true) ?? PRACTICE_TEAM[0].id;
    const st = PRACTICE_STYLE[who] ?? PRACTICE_STYLE['practice:meera'];
    const builtIn = playbookFor(rule).length;
    const take = st.steps === 'all' ? builtIn : st.steps === 'first2' ? Math.min(2, builtIn) : st.steps === 'first' ? 1 : 0;
    const plan: { kind: 'step' | 'note' | 'handoff'; n?: number }[] = [];
    if (unit(`${x}|handoff`) < st.handoff) plan.push({ kind: 'handoff' });
    for (let i = 0; i < take; i++) if (i === 0 || unit(`${x}|skip|${i}`) >= st.skip) plan.push({ kind: 'step', n: i });
    if (unit(`${x}|note`) < st.note) plan.push({ kind: 'note' });
    const span = Math.max(0.25 * H, resolvedAt - openedAt);
    let n = 0;
    const base = { aggregateId: x, shipmentId: res.shipmentId, source: 'sim' as const };
    const mk = (at: number, actor: string, body: Record<string, unknown>) =>
      out.push({ ...base, id: evtId('sim', x, 'KH', n++), occurredAt: at, recordedAt: at, actor, exceptionId: x, ...body } as unknown as KernelEvent);
    // the marker first, so a second run skips this exception even when it records nothing else
    plan.forEach((p, i) => {
      const at = Math.round(openedAt + (span * (i + 1)) / (plan.length + 1));
      if (p.kind === 'step') mk(at, who, { type: 'PLAYBOOK_STEP', step: p.n, done: true });
      else if (p.kind === 'note') mk(at, who, { type: 'EXC_COMMENT', text: 'Practice note: what was found and agreed with the carrier (simulated).' });
      else {
        const other = PRACTICE_TEAM.filter((q) => q.id !== who)[Math.floor(unit(`${x}|to`) * (PRACTICE_TEAM.length - 1))].id;
        mk(at, who, { type: 'EXC_ASSIGN', assignee: other });
      }
    });
    if (!plan.length) mk(Math.round(openedAt + span / 2), who, { type: 'PLAYBOOK_STEP', step: 0, done: false }); // an untick changes nothing but marks the case done
    if (unit(`${x}|reopen`) < st.reopen && resolvedAt + 12 * H <= now) {
      mk(resolvedAt + 6 * H, who, { type: 'EXC_COMMENT', text: 'Reopened (practice): the promised time did not hold.' });
      mk(resolvedAt + 12 * H, 'sim', { type: 'EXC_RESOLVE', reason: res.reason, text: 'Practice history: resolved again after it came back.' });
    }
  }
  return out;
}
