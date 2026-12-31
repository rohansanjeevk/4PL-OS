// Rate-request queue filter (#1864): waiting / all answered / paused partition the requests, using the same
// weekOf/weekSummary split each request card shows; all keeps their order.
import { filterRateRequests, weekOf, weekSummary, type RateQuote, type RateRequest, type RateRequestState } from '../../src/kernel/raterequest';
import { ok, done } from './_ok';

const D = 864e5;
const NOW = Date.UTC(2026, 11, 16, 10); // a Wednesday; weekday 1 (Monday) weeks start 2026-12-14
const req = (id: string, active: boolean, carriers: string[]): RateRequest & { by: string; at: number } => ({
  id,
  name: id,
  lanes: [{ from: 'DEL', to: 'BOM' }],
  trucks: ['32 ft MXL closed'],
  carriers,
  weekday: 1,
  openDays: 3,
  validDays: 14,
  active,
  by: 'admin1',
  at: NOW - 10 * D,
});
const quote = (requestId: string, partyId: string, week: string): RateQuote => ({
  id: `${requestId}-${partyId}-${week}`,
  requestId,
  week,
  partyId,
  rates: [{ from: 'DEL', to: 'BOM', truck: '32 ft MXL closed', rateInr: 42000 }],
  validTo: NOW + 14 * D,
  at: NOW,
  via: 'link',
});

const waiting = req('rr_waiting1', true, ['DLV', 'TCI']);
const answered = req('rr_answered1', true, ['DLV']);
const paused = req('rr_paused1', false, ['DLV']);
const week = weekOf(NOW, 1);
const st: RateRequestState = {
  requests: new Map([waiting, answered, paused].map((r) => [r.id, r])),
  quotes: [quote(waiting.id, 'DLV', week), quote(answered.id, 'DLV', week), quote(paused.id, 'DLV', week)],
};
const ids = (q: Parameters<typeof filterRateRequests>[1]) => filterRateRequests(st, q, NOW).map((r) => r.id).join();

ok('all shows every request in order', ids('all') === 'rr_waiting1,rr_answered1,rr_paused1');
ok('waiting is an active request with a transporter still to answer this week', ids('waiting') === 'rr_waiting1');
ok('answered is an active request where every transporter answered this week', ids('answered') === 'rr_answered1');
ok('paused is its own queue, answered or not', ids('paused') === 'rr_paused1');
ok(
  'the three queues partition the requests',
  filterRateRequests(st, 'waiting', NOW).length + filterRateRequests(st, 'answered', NOW).length + filterRateRequests(st, 'paused', NOW).length === st.requests.size,
);
ok(
  'the waiting queue agrees with the card summary',
  weekSummary(st, waiting.id, week)!.notAnswered.join() === 'TCI' && weekSummary(st, answered.id, week)!.notAnswered.length === 0,
);
const lastWeek: RateRequestState = { requests: st.requests, quotes: [quote(answered.id, 'DLV', '2026-12-07')] };
ok('an answer from an earlier week does not close this week', filterRateRequests(lastWeek, 'waiting', NOW).map((r) => r.id).join() === 'rr_waiting1,rr_answered1');
ok('no requests filters to nothing', filterRateRequests({ requests: new Map(), quotes: [] }, 'waiting', NOW).length === 0);
done();
