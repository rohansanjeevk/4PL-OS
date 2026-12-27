import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { bookingAdvice } from '../../src/kernel/aitasks';
import { gradeBookingAdvice } from '../../src/kernel/aibookingbench';
import { advicePrompt, draftBooking, proposeBooking, readAdvice, type BookingCtx } from '../../src/kernel/bookingagent';
import { projectOrders, scorecards } from '../../src/kernel/orders';
import { projectAudit } from '../../src/kernel/audit';
import { sampleSeed } from '../../src/kernel/samplecards';
import { SITUATIONS } from '../../src/kernel/academy';
import '../../src/kernel/lessons';
import { H } from '../../src/kernel/ids';
import type { ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 21, 6);
const situation = SITUATIONS['booking-load']({ learner: 'u1', lessonId: 'x', attempt: 1, now: now - H });
const events = [...sampleSeed({ workspace: 'sandbox', now: now - H, cards: new Map(), dieselWeeks: new Set(), has: () => false }), ...situation.events].sort((a, b) => a.recordedAt - b.recordedAt || a.id.localeCompare(b.id));
const shipments = new Map<string, ShipmentState>();
const orders = projectOrders(events, shipments, now);
const audit = projectAudit(events, shipments, orders.loads, undefined, true);
const ctx: BookingCtx = { events, loads: orders.loads, shipments, cards: scorecards([], orders.tenders), rateCards: audit.cards, evidence: audit.evidence, blocked: new Set(), workspace: 'sandbox', role: 'contributor', me: 'u1', now };
const proposal = proposeBooking(draftBooking(orders.loads.get(String(situation.facts.loadId)), ctx)!, ctx).proposal;
const golden = JSON.parse(readFileSync('tests/fixtures/ai/booking-advice-golden.json', 'utf8')) as { good: unknown; bad: { reply: unknown; failure: string }[] };
ok('practice proposal has a ranked shortlist for the no-AI fallback', proposal.legs.length === 1 && proposal.legs[0].options.length >= 2 && proposal.legs[0].options[0].rank === 1);
ok('good golden passes the code grader', gradeBookingAdvice(golden.good, proposal).length === 0);
for (const bad of golden.bad) ok(`grader rejects ${bad.failure}`, gradeBookingAdvice(bad.reply, proposal).includes(bad.failure));
let input = '';
let reply = golden.good;
const original = (globalThis as { window?: unknown }).window;
Object.assign(globalThis, { window: {} });
setSampleProvider(async () => ({ json: async (prompt: string) => { input = prompt; return reply; } }));
try {
  const advice = await bookingAdvice(advicePrompt(proposal));
  ok('stand-in uses the gateway and the generated shortlist', input === advicePrompt(proposal) && gradeBookingAdvice(advice, proposal).length === 0 && readAdvice(advice, proposal).picks[1] === proposal.legs[0].options[1].partyId);
  reply = golden.bad[0].reply;
  const invalid = await bookingAdvice(advicePrompt(proposal));
  ok('invented option is graded and the reader makes no selection', gradeBookingAdvice(invalid, proposal).includes('unknown option') && Object.keys(readAdvice(invalid, proposal).picks).length === 0);
  setSampleProvider(null);
  let unavailable = false;
  try { await bookingAdvice(advicePrompt(proposal)); } catch { unavailable = true; }
  ok('without AI the deterministic first-ranked choice remains available', unavailable && !!proposal.legs[0].options[0].partyId);
} finally {
  setSampleProvider(null);
  Object.assign(globalThis, { window: original });
}
// The UI starts with no AI choices; its existing pickOf uses the first ranked option until a person changes it.
ok('empty reader result leaves the ranked first carrier available', Object.keys(readAdvice(null, proposal).picks).length === 0 && !!proposal.legs[0].options[0].partyId);
done();
