// Self-service quotes in the client portal (#188): a client asks, a person prices and approves, the client sees
// prices only (never cost, carrier, margin or the lateness estimate), accepts, and an order is created. The
// client's answer counts only for the latest approved version, before it expires, and once, the same on the team's
// side, the client's side and in the database function. The allowlist here and in the migration agree.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { clientSafeQuote, newRequestId, offerFor, orderFromRequest, orderIdFor, portalQuotes, projectRequests, quoteFromRequest, quoteClientOf, requestErrors, requestRoutes, REQUEST_KEYS, REQUEST_ID, type QuoteRequest } from '../../src/kernel/portalquote';
import { priceLane, projectQuotes, newLane } from '../../src/kernel/quote';
import { PORTAL_EVENT_TYPES, portalEvents, portalView } from '../../src/kernel/portal';
import { projectOrders } from '../../src/kernel/orders';
import type { CardState } from '../../src/kernel/audit';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 18, 10);
let t = now - 10 * D;
const E = (x: Record<string, unknown>, live = true) => ({ id: `e${t}`, aggregateId: '_quote', shipmentId: '_quote', occurredAt: t, recordedAt: (t += 1000), source: 'manual', actor: 'u1', ...(live ? { ws: 'live' } : {}), ...x }) as unknown as KernelEvent;

// ---------- the request ----------
const req: QuoteRequest = { id: newRequestId(now, () => 0.5), clientId: 'KES', mode: 'ocean', from: 'PNQ', to: 'DUS', readyAt: now + 3 * D, requiredAt: now + 35 * D, description: 'Cotton shirts in cartons', pieces: 400, weightKg: 9200, volumeCbm: 48, incoterm: 'FOB', po: 'PO-7781' };
ok('a new request id has the form the database accepts', REQUEST_ID.test(req.id), req.id);
ok('a complete request has no errors', requestErrors(req, now).length === 0, requestErrors(req, now).join(' '));
const bad = (p: Partial<QuoteRequest>) => requestErrors({ ...req, ...p }, now).length > 0;
ok('start and end must differ', bad({ to: 'PNQ' }));
ok('a route the team has no lane for is refused, so every accepted quote can be planned', bad({ from: 'INNSA', to: 'NLRTM' }) && bad({ mode: 'air' }) && requestRoutes().every((x) => requestErrors({ ...req, ...x }, now).length === 0));
ok('an unknown place is refused', bad({ from: 'XXXXX' }));
ok('delivery must be after the ready date', bad({ requiredAt: req.readyAt - D }));
ok('a ready date long past is refused', bad({ readyAt: now - 5 * D }));
ok('pieces must be a whole number', bad({ pieces: 2.5 }) && bad({ pieces: 0 }));
ok('weight and volume must be positive', bad({ weightKg: 0 }) && bad({ volumeCbm: -1 }));
ok('warehouse is not a mode one can ask for', bad({ mode: 'warehouse' }));
ok('the goods must be described', bad({ description: '  ' }) && bad({ description: 'x'.repeat(201) }));
ok('unknown delivery terms are refused', bad({ incoterm: 'XYZ' }));

// ---------- pricing it ----------
const card: CardState = { id: 'rc:HLCU:PNQ:DUS', version: 1, partyId: 'HLCU', from: 'PNQ', to: 'DUS', mode: 'ocean', ccy: 'INR', basis: 'container', base: { '40HC': 150000 }, charges: [], validFrom: 0, validTo: 9e15, publishedBy: 'x', publishedAt: 0, history: [] };
const draft = quoteFromRequest(req, 'Q-2612-007', { id: 'q_a', margin: 0.2, lateCostPerDayInr: 20000 });
ok('a draft from a request is for that client, links the request and has one lane of one shipment', draft.clientId === 'KES' && draft.requestId === req.id && draft.lanes.length === 1 && draft.lanes[0].volume === 1 && draft.lanes[0].key === 'ocean|PNQ|DUS');
const air = quoteFromRequest({ ...req, mode: 'air', from: 'BOM', to: 'FRA', weightKg: 300, volumeCbm: 3 }, 'Q', { id: 'q_air', margin: 0.2, lateCostPerDayInr: 0 });
ok('air is priced on the chargeable weight', air.lanes[0].units === 501, String(air.lanes[0].units));
const line = priceLane(draft, draft.lanes[0], new Map([[card.id, card]]), [], now);
ok('the lane is priced from the rate card and the margin', line.freightInr === 150000 && Math.abs(line.priceInr! - 187500) < 1e-6 && line.carrier === 'HLCU');
const offer = offerFor(draft)!;
ok('an offer is made only for a quote that prices an existing client’s request', !!offer && offerFor({ ...draft, requestId: undefined }) === undefined && offerFor({ ...draft, clientId: '' }) === undefined);

const requested = E({ type: 'QUOTE_REQUESTED', request: req, via: 'portal', actor: 'client:abc', source: 'portal' });
const drafted = E({ type: 'QUOTE_DRAFTED', quote: draft });
const sent1 = E({ type: 'QUOTE_SENT', quoteId: 'q_a', version: 1, lines: [line], margin: 0.2, validTo: now + 14 * D, offer });
const answer = (version: number, a: 'accepted' | 'declined', extra: Record<string, unknown> = {}) => E({ type: 'QUOTE_ANSWERED', quoteId: 'q_a', requestId: req.id, clientId: 'KES', version, answer: a, via: 'portal', actor: 'client:abc', source: 'portal', ...extra });

// ---------- what the client sees ----------
const keysDeep = (o: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(o)) o.forEach((x) => keysDeep(x, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) (out.add(k), keysDeep(v, out));
  return out;
};
const safeSent = clientSafeQuote(sent1)!;
const keys = keysDeep(safeSent);
ok('the client’s copy of a sent quote has prices and no cost, carrier, margin or lateness estimate', keys.has('priceInr') && !['margin', 'freightInr', 'freightFrom', 'carrier', 'lateInr', 'lateLo', 'lateHi', 'enteredCostInr', 'units', 'equipment', 'lateCostPerDayInr'].some((k) => keys.has(k)), [...keys].join());
ok('and none of the cost figures by value', !JSON.stringify(safeSent).includes('150000'));
ok('a draft never reaches the client', clientSafeQuote(drafted) === null);
ok('a quote with no offer never reaches the client', clientSafeQuote(E({ type: 'QUOTE_SENT', quoteId: 'q_x', version: 1, lines: [line], margin: 0.2, validTo: now + D })) === null);
ok('a practice quote never reaches the client', clientSafeQuote(E({ type: 'QUOTE_SENT', quoteId: 'q_a', version: 1, lines: [line], margin: 0.2, validTo: now + D, offer }, false)) === null);
ok('a team outcome with no client is not copied, and its reason never is', clientSafeQuote(E({ type: 'QUOTE_OUTCOME', quoteId: 'q_a', outcome: 'lost', reason: 'too cheap for us' })) === null && !JSON.stringify(clientSafeQuote(E({ type: 'QUOTE_OUTCOME', quoteId: 'q_a', outcome: 'withdrawn', reason: 'internal note', clientId: 'KES' }))).includes('internal note'));
ok('each quote event belongs to its client', quoteClientOf(requested) === 'KES' && quoteClientOf(sent1) === 'KES' && quoteClientOf(answer(1, 'accepted')) === 'KES');

let pq = portalQuotes([requested], 'KES', now);
ok('a new request waits for a price', pq.length === 1 && pq[0].status === 'waiting' && !pq[0].offer);
pq = portalQuotes([requested, drafted], 'KES', now);
ok('a draft being priced shows nothing new to the client', pq[0].status === 'waiting');
pq = portalQuotes([requested, drafted, sent1], 'KES', now);
ok('an approved price shows with its validity', pq[0].status === 'offered' && pq[0].offer!.lines[0].priceInr === line.priceInr && pq[0].offer!.validTo === now + 14 * D && pq[0].offer!.number === 'Q-2612-007');
ok('another client sees none of it', portalQuotes([requested, drafted, sent1], 'AUR', now).length === 0);
ok('an expired price says so', portalQuotes([requested, sent1], 'KES', now + 15 * D)[0].status === 'expired');

// ---------- the answer ----------
const accepted = answer(1, 'accepted');
let quotes = projectQuotes([requested, drafted, sent1, accepted]);
ok('the client’s acceptance wins the quote', quotes.get('q_a')!.status === 'won' && quotes.get('q_a')!.answer?.answer === 'accepted' && quotes.get('q_a')!.outcome?.reason === 'Accepted by the client');
pq = portalQuotes([requested, drafted, sent1, accepted], 'KES', now);
ok('the client sees it accepted, with their order reference', pq[0].status === 'accepted' && pq[0].orderRef === 'PO-7781');
let reqs = projectRequests([requested, drafted, sent1, accepted], quotes, now);
ok('the team sees the request accepted, with its quote', reqs[0].status === 'accepted' && reqs[0].quote?.id === 'q_a');

const sent2 = E({ type: 'QUOTE_SENT', quoteId: 'q_a', version: 2, lines: [{ ...line, priceInr: 180000 }], margin: 0.17, validTo: now + 14 * D, offer });
quotes = projectQuotes([requested, drafted, sent1, sent2, answer(1, 'accepted')]);
ok('an answer to a superseded version is ignored by the team', quotes.get('q_a')!.status === 'sent' && !quotes.get('q_a')!.answer);
pq = portalQuotes([requested, drafted, sent1, sent2, answer(1, 'accepted')], 'KES', now);
ok('and by the client’s page, which shows the new price', pq[0].status === 'offered' && pq[0].offer!.version === 2 && pq[0].offer!.lines[0].priceInr === 180000);
const late = E({ type: 'QUOTE_ANSWERED', quoteId: 'q_a', requestId: req.id, clientId: 'KES', version: 1, answer: 'accepted', via: 'portal', recordedAt: now + 20 * D });
ok('an answer after the price expired is ignored on both sides', projectQuotes([requested, drafted, sent1, late]).get('q_a')!.status === 'sent' && portalQuotes([requested, sent1, late], 'KES', now + 21 * D)[0].status === 'expired');
quotes = projectQuotes([requested, drafted, sent1, answer(1, 'declined', { reason: 'Too dear' }), answer(1, 'accepted')]);
ok('the first answer holds: a decline then an accept stays declined', quotes.get('q_a')!.status === 'lost' && quotes.get('q_a')!.outcome?.reason === 'Declined by the client: Too dear');
const redraft = E({ type: 'QUOTE_DRAFTED', quote: { ...draft, margin: 0.3 } });
ok('a redraft not yet approved does not change what the client may accept', projectQuotes([requested, drafted, sent1, redraft, answer(1, 'accepted')]).get('q_a')!.status === 'won');
ok('an answer naming another client is ignored', projectQuotes([requested, drafted, sent1, answer(1, 'accepted', { clientId: 'AUR' })]).get('q_a')!.status === 'sent');
const withdrawn = E({ type: 'QUOTE_OUTCOME', quoteId: 'q_a', outcome: 'withdrawn', reason: 'Lane closed', clientId: 'KES' });
pq = portalQuotes([requested, drafted, sent1, withdrawn, answer(1, 'accepted')], 'KES', now);
ok('a withdrawn quote shows withdrawn and cannot then be accepted', pq[0].status === 'withdrawn' && !pq[0].answer && projectQuotes([requested, drafted, sent1, withdrawn, answer(1, 'accepted')]).get('q_a')!.status === 'withdrawn');

// ---------- the order ----------
const order = orderFromRequest(req);
ok('an accepted request gives one order with a fixed id, the client’s reference and the cargo', order.id === orderIdFor(req.id) && order.id === `ORD-${req.id}` && order.ref === 'PO-7781' && order.clientId === 'KES' && order.origin === 'PNQ' && order.lines.length === 1 && order.lines[0].qty === 400 && order.weightKg === 9200);
ok('with no reference of their own the order gets one from the request', orderFromRequest({ ...req, po: undefined }).ref === `QR-${req.id.slice(3).toUpperCase()}`);
const orderEv = E({ type: 'ORDER_CREATED', order, aggregateId: order.id, shipmentId: order.id, source: 'portal', actor: 'client:abc' });
const { orders } = projectOrders([orderEv], new Map(), now);
ok('the order lands in Orders, open', orders.get(order.id)?.status === 'Open' && orders.get(order.id)?.clientId === 'KES');

reqs = projectRequests([requested, E({ type: 'QUOTE_REQUESTED', request: { ...req, id: 'qr_second1' }, via: 'email' })], projectQuotes([requested]), now);
ok('requests list newest first, a new one with no quote is new', reqs.length === 2 && reqs[0].request.id === 'qr_second1' && reqs[0].status === 'new' && reqs[0].via === 'email');
ok('a repeated request is counted once', projectRequests([requested, requested], new Map(), now).length === 1);
ok('a request being priced shows so', projectRequests([requested, drafted], projectQuotes([requested, drafted]), now)[0].status === 'pricing');
ok('an offered request past its validity shows expired', projectRequests([requested, drafted, sent1], projectQuotes([requested, drafted, sent1]), now + 15 * D)[0].status === 'expired');

// ---------- the portal page itself is unchanged ----------
ok('the client-safe copy now holds the four quote events', ['QUOTE_REQUESTED', 'QUOTE_SENT', 'QUOTE_OUTCOME', 'QUOTE_ANSWERED'].every((x) => (PORTAL_EVENT_TYPES as readonly string[]).includes(x)));
ok('practice quote events are dropped from the portal', portalEvents([E({ type: 'QUOTE_REQUESTED', request: req, via: 'portal' }, false)]).length === 0);
const v = portalView([requested, sent1, accepted], 'KES', now);
ok('quote events do not add shipments or money fields to the portal page', v.rows.length === 0 && !/"(cost|revenue|margin|price)[A-Za-z_]*"\s*:/i.test(JSON.stringify({ ...v, pod: [] })));

// ---------- the database copy agrees ----------
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261218060000_portal_quotes.sql'), 'utf8');
const arr = (after: string) => {
  const i = sql.indexOf(after);
  const m = /array\[([^\]]*)\]/.exec(sql.slice(i));
  return i < 0 || !m ? [] : m[1].split(',').map((s) => s.trim().replace(/'/g, ''));
};
ok('the request keys the database copies are the same as here', arr("'request', public.pick(e -> 'request',").join() === REQUEST_KEYS.join(), arr("'request', public.pick(e -> 'request',").join());
ok('the offer keys agree', arr("'offer', public.pick(e -> 'offer',").join() === 'clientId,requestId,number,title' && arr("public.pick(l, ").join() === 'key,mode,from,to,volume');
ok('the line keys agree: price and surcharge only', arr("public.pick(x, ").join() === 'laneKey,priceInr,surchargeInr');
ok('the order the database writes has the same id, reference and line as here', sql.includes("'id', 'ORD-' || (req ->> 'id')") && sql.includes("'QR-' || upper(substr(req ->> 'id', 4))") && sql.includes("'sku', 'QUOTED'"));
ok('the request bounds agree', sql.includes("'^qr_[a-z0-9]{6,40}$'") && sql.includes(">= 20") && sql.includes("('EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP')"));
ok('a lane from the request uses the standard basis for sea', draft.lanes[0].units === newLane('ocean', 'PNQ', 'DUS', 1).units);

done();
