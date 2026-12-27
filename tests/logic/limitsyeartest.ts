// The limits on what agents may spend alone, and their receipts, over a run with every such agent in it (#1474). A few weeks here, with
// faults planted to show that the check can fail; whole years with `pnpm check limitsyear`. What it does not show is in docs/AGENTS.md.
import { ok, done } from './_ok';
import { auditYear, receiptsOf, reconcile, runYear, unnamed, verify, type YearSettings } from './_limitsyear';
import type { KernelEvent } from '../../src/kernel/types';

const S: YearSettings = { seed: 7, world: 'rough', limits: 'middle', days: 24, stepH: 12, shipmentsPerWeek: 5 };
type Ev<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;
const isA = <T extends KernelEvent['type']>(type: T) => (e: KernelEvent): e is Ev<T> => e.type === type;
const show = (x: string[]) => `${x.length}: ${x.slice(0, 3).join(' | ')}`;

// ---- the run ----
const y = runYear(S);
const a = auditYear(y.log);
const by = (who: string) => a.spends.filter((s) => s.by === who).length;
ok('the carrier desk, the autopilot and the ops room all spent alone, and everyday jobs were done alone', by('carrier desk') > 0 && by('autopilot') > 0 && by('ops room') > 0 && a.alone.duty.length > 0, JSON.stringify({ desk: by('carrier desk'), autopilot: by('autopilot'), room: by('ops room'), jobs: a.alone.duty.length }));
ok('an admin changed the limits while it ran', a.changes >= 12, String(a.changes));
ok('no 24 hours passed the worst day of the limits then in force', a.over.length === 0, show(a.over));
ok('and the limits were felt: one window came past half of its worst day, and steps were left to a person', (a.closest?.share ?? 0) > 0.5 && y.leftToPeople > 0, JSON.stringify(a.closest));
ok('what was written without asking first was refused at the write', y.refusedDocs.length > 0 && y.refusedDocs.every((x) => /person must|Set the most|Over the most|together/i.test(x)), show(y.refusedDocs));
ok('every rupee spent alone belongs to one action, and every action holds the money it says', a.unmatched.length === 0, show(a.unmatched));

// ---- a receipt for each action ----
const r = await receiptsOf(y, a.alone);
const actions = a.alone.duty.length + a.alone.bookings.length + a.alone.moves.length;
ok('every action done alone has a receipt', r.failed.length === 0 && r.made.length === actions && actions > 0, show(r.failed));
const broken = verify(r.made);
ok('the separate script passes every one', broken.length === 0, show(broken));
ok('each names the limit that let it through, and the shared one where it spent', unnamed(r.made).length === 0, show(unnamed(r.made)));
ok('and none is missing, doubled or about something the log does not hold', reconcile(r.made, y.log, a.alone).length === 0, show(reconcile(r.made, y.log, a.alone)));

// ---- planted: a limit skipped ----
const skipped = runYear({ ...S, limits: 'small', unguarded: true });
const b = auditYear(skipped.log);
ok('planted: with the limits not asked at the write, days over the worst day are found', b.over.length > 0, show(b.over));
const late = auditYear([...y.log, { ...y.log.find(isA('AGENT_SHARED_LIMIT_SET'))!, id: 'cut', perDayInr: 1, recordedAt: y.end, occurredAt: y.end } as KernelEvent, ...y.log.filter((e) => e.type === 'TENDER_SENT' && e.actor === 'system').slice(0, 1).map((e) => ({ ...e, id: 'after', recordedAt: y.end + 1, occurredAt: y.end + 1, tender: { ...(e as Ev<'TENDER_SENT'>).tender, id: 'after', expiresAt: y.end + 1e9 } }) as KernelEvent)]);
ok('planted: a tender sent after an admin cut the limit is held to the new limit, not the old one', late.over.length === 1, show(late.over));

// ---- planted: two actions counted once ----
const booked = y.log.find((e): e is Ev<'AGENT_BOOKING_MADE'> => e.type === 'AGENT_BOOKING_MADE' && e.alone)!;
const twice = auditYear([...y.log, { ...booked, id: 'second', proposalId: 'second' } as KernelEvent]);
ok('planted: two bookings that share one record of money are found', twice.unmatched.some((x) => /claimed by 2 actions/.test(x)), show(twice.unmatched));
const move = y.log.find((e): e is Ev<'MITIGATION'> => e.type === 'MITIGATION' && e.actor === 'system')!;
const lost = auditYear(y.log.filter((e) => e !== move));
ok('planted: a move approved alone whose money is not in the log is found', lost.unmatched.some((x) => /never ordered/.test(x)), show(lost.unmatched));
const nobody = auditYear([...y.log, { ...move, id: 'extra', legSeq: 99 } as KernelEvent]);
ok('planted: so is money no action owns up to', nobody.unmatched.some((x) => /no action says so/.test(x)), show(nobody.unmatched));

// ---- planted: a receipt for something that never happened ----
// made from a log with an invented move in it, so the receipt holds together by itself; only the real log shows that it is false
const acted = y.log.find((e): e is Ev<'OPS_ACTED_ALONE'> => e.type === 'OPS_ACTED_ALONE' && e.approved.length > 0 && e.planId === move.planId)!;
const as = <T extends { id: string }>(e: T): T => JSON.parse(JSON.stringify(e).replaceAll(move.planId!, 'PLAN_invented').replaceAll(`"id":"${e.id}"`, `"id":"${e.id}x"`)) as T;
const invented = y.log.flatMap((e) => ((e.type === 'OPS_PLAN' && e.plan.id === move.planId) || ('planId' in e && e.planId === move.planId) ? [e, as(e)] : [e]));
const f = await receiptsOf({ log: invented, end: y.end }, { duty: [], bookings: [], tenders: [], moves: [{ planId: 'PLAN_invented', moveId: acted.approved[0] }] });
const never = reconcile([...r.made, ...f.made], y.log, a.alone);
ok('planted: a receipt for something that never happened is found', f.made.length === 1 && never.some((x) => /PLAN_invented.*does not hold/.test(x)), `${show(f.failed)} ${show(never)}`);
ok('the script alone passes that one: it holds together by itself, so it is the log, its seal and the digest that show it false', verify(f.made).length === 0, show(verify(f.made)));
ok('planted: so are a receipt left out and one given twice', reconcile(r.made.slice(1), y.log, a.alone).some((x) => /no receipt was made/.test(x)) && reconcile([...r.made, r.made[0]], y.log, a.alone).some((x) => /second one/.test(x)));
const changed = structuredClone(r.made.find((m) => m.receipt.version === 2)!);
(changed.receipt.lines.find((l) => l.kind === 'money')!.data as Record<string, unknown>).costInr = 1;
ok('planted: a receipt changed after it was made fails the script', verify([changed]).length === 1);

done();
