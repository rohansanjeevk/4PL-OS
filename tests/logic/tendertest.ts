// Lane tenders (#97): bids ranked on price plus expected lateness, the suggested award within capacity and the
// cap, awards checked in code, and an approved award published as the lanes' rate cards.
import { ok, done } from './_ok';
import { projectRfqs, rankLane, suggestedAward, awardErrors, cardsFor, parseBidSheet, sampleBids, carrierPerf, laneKey, type Rfq, type Perf, type BidState } from '../../src/kernel/rfq';
import type { CardState } from '../../src/kernel/audit';

let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_rfq', shipmentId: '_rfq', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const lk = laneKey('ocean', 'INNSA', 'NLRTM');
const rfq: Rfq = { id: 'r1', title: 'Test', lanes: [{ key: lk, mode: 'ocean', from: 'INNSA', to: 'NLRTM', volume: 20, units: 1, basis: 'container', equipment: '40HC' }], dueAt: 9e12, lateCostPerDayInr: 20000, maxShare: 0.7 };
const bid = (partyId: string, rate: number, capacity: number) => ({ id: `b_${partyId}`, rfqId: 'r1', partyId, laneKey: lk, ccy: 'INR' as const, rate, capacity, validTo: 9e12, via: 'manual' as const });
const evs = [E({ type: 'RFQ_OPENED', rfq }), E({ type: 'RFQ_BID', bid: bid('MAEU', 100000, 20) }), E({ type: 'RFQ_BID', bid: bid('HLCU', 95000, 20) }), E({ type: 'RFQ_BID', bid: bid('CMDU', 110000, 5) })];
let st = projectRfqs(evs);
const r = st.get('r1')!;
ok('tender and bids are projected', r.status === 'open' && r.bids.length === 3);
// a revised bid replaces the earlier one
st = projectRfqs([...evs, E({ type: 'RFQ_BID', bid: { ...bid('CMDU', 105000, 6), id: 'b_CMDU2' } })]);
ok('a revised bid replaces the earlier one', st.get('r1')!.bids.length === 3 && st.get('r1')!.bids.find((b) => b.partyId === 'CMDU')!.rate === 105000 && st.get('r1')!.bids.find((b) => b.partyId === 'CMDU')!.revisions === 1);

// HLCU is cheaper but late half the time, 4 days when late; MAEU late 10%, 2 days
const perf: Record<string, Perf> = {
  MAEU: { partyId: 'MAEU', basis: 'lane', n: 40, late: 4, pLate: 0.1, lo: 0.04, hi: 0.23, daysWhenLate: 2 },
  HLCU: { partyId: 'HLCU', basis: 'lane', n: 40, late: 20, pLate: 0.5, lo: 0.35, hi: 0.65, daysWhenLate: 4 },
  CMDU: { partyId: 'CMDU', basis: 'none', n: 0, late: 0, pLate: NaN, lo: 0, hi: 1, daysWhenLate: NaN },
};
const lr = rankLane(r, r.lanes[0], r.bids, (p) => perf[p], new Map());
ok('the cheapest price does not win when it is often late', lr.rows[0].bid.partyId === 'MAEU' && lr.rows.find((x) => x.bid.partyId === 'HLCU')!.lateInr === 0.5 * 4 * 20000, lr.rows.map((x) => `${x.bid.partyId}:${Math.round(x.costInr)}`).join(' '));
ok('a carrier with no history takes the mode average of the bidders', lr.rows.find((x) => x.bid.partyId === 'CMDU')!.perfFrom === 'mode average' && Math.abs(lr.rows.find((x) => x.bid.partyId === 'CMDU')!.lateDays - (24 / 80) * (88 / 24)) < 1e-9);
ok('the lateness estimate carries a range', lr.rows.every((x) => x.lateLoInr <= x.lateInr && x.lateInr <= x.lateHiInr));
const shareOf = (p: string) => lr.rows.find((x) => x.bid.partyId === p)!.suggested;
ok('the suggested split respects the cap on one carrier', Math.abs(shareOf('MAEU') - 0.7) < 1e-9);
ok('the suggested split respects capacity', shareOf('CMDU') <= 5 / 20 + 1e-9);
ok('the suggested split covers the volume when bids allow', Math.abs(lr.suggested.covered - 1) < 1e-9 && lr.shortfall === 0);
ok('the suggested split is cheaper overall than picking on price alone', lr.suggested.priceInr + lr.suggested.lateInr < lr.cheapest.priceInr + lr.cheapest.lateInr);

// the brute check: no other split in 5% steps is cheaper within the limits
const rows = lr.rows;
let best = Infinity;
for (let a = 0; a <= 20; a++)
  for (let b = 0; a + b <= 20; b++) {
    const c = 20 - a - b;
    const s = [a / 20, b / 20, c / 20];
    if (s.some((x, i) => x > rows[i].maxShare + 1e-9)) continue;
    best = Math.min(best, s.reduce((acc, x, i) => acc + x * rows[i].costInr, 0));
  }
const mine = rows.reduce((acc, x) => acc + x.suggested * x.costInr, 0);
ok('no split within the limits is cheaper than the suggestion', mine <= best + 1e-6, `${mine} vs ${best}`);

// awards checked in code
const award = suggestedAward([lr]);
ok('the suggested award passes the checks', awardErrors(r, award).length === 0);
ok('an award above a bid’s capacity is refused', awardErrors(r, [{ laneKey: lk, partyId: 'CMDU', bidId: 'b_CMDU', share: 0.5 }]).some((e) => /more than the 5/.test(e)));
ok('shares above the volume are refused', awardErrors(r, [{ laneKey: lk, partyId: 'MAEU', bidId: 'b_MAEU', share: 0.7 }, { laneKey: lk, partyId: 'HLCU', bidId: 'b_HLCU', share: 0.7 }]).some((e) => /add up to 140%/.test(e)));
ok('an award to a carrier with no bid is refused', awardErrors(r, [{ laneKey: lk, partyId: 'ONEY', bidId: 'b_ONEY', share: 0.2 }]).length > 0);
const bad = projectRfqs([...evs, E({ type: 'RFQ_AWARDED', rfqId: 'r1', awards: [{ laneKey: lk, partyId: 'CMDU', bidId: 'b_CMDU', share: 1 }] })]);
ok('a failing award in the log is ignored by the projection', bad.get('r1')!.status === 'open');
const good = projectRfqs([...evs, E({ type: 'RFQ_AWARDED', rfqId: 'r1', awards: award })]);
ok('an approved award closes the tender', good.get('r1')!.status === 'awarded' && good.get('r1')!.award!.by === 'u');
ok('bids after the award are ignored', projectRfqs([...evs, E({ type: 'RFQ_AWARDED', rfqId: 'r1', awards: award }), E({ type: 'RFQ_BID', bid: bid('ONEY', 1, 99) })]).get('r1')!.bids.length === 3);

// cards
const prev: CardState = { id: `rc:MAEU:INNSA:NLRTM`, version: 3, partyId: 'MAEU', from: 'INNSA', to: 'NLRTM', mode: 'ocean', ccy: 'USD', basis: 'container', base: { '40HC': 1500 }, charges: [{ code: 'BAF' as any, amount: 100, ccy: 'USD', per: 'container' }], validFrom: 0, validTo: 9e12, publishedBy: 'x', publishedAt: 0, history: [] };
const cards = cardsFor(r, award, new Map([[prev.id, prev]]), 1000);
const mc = cards.find((c) => c.partyId === 'MAEU')!;
ok('a winning bid becomes the next version of the carrier’s card, keeping its other charges', mc.version === 4 && mc.base['40HC'] === 100000 && mc.ccy === 'INR' && mc.charges.length === 1 && mc.source === 'Tender: Test');
ok('one card per winning bid', cards.length === award.length);
const withCard = rankLane(r, r.lanes[0], r.bids, (p) => perf[p], new Map([[prev.id, prev]]));
ok('the bid is compared with the current card', withCard.rows.find((x) => x.bid.partyId === 'MAEU')!.currentInr! > 0);

// sheet and samples
const sh = parseBidSheet('carrier,from,to,rate,ccy,capacity\nMaersk, INNSA, NLRTM, 1700, USD, 8\nEK, INNSA, NLRTM, 3, USD, 5\nONEY, INNSA, DEHAM, 1600, USD, 4', rfq, 5);
ok('a pasted sheet gives bids and readable errors', sh.bids.length === 1 && sh.bids[0].partyId === 'MAEU' && sh.errors.length === 2 && /does not run ocean/.test(sh.errors.join(' ')));
const sb = sampleBids(rfq, new Map(), 5);
ok('practice bids come only from carriers in the lane’s mode and say they are simulated', sb.length > 0 && sb.every((b) => ['MAEU', 'HLCU', 'CMDU', 'ONEY'].includes(b.partyId) && b.via === 'sample'));

// performance from legs
const leg = (party: string, from: string, lateH: number) => ({ partyId: party, mode: 'ocean', from, to: 'NLRTM', milestones: [{ plannedAt: 0, act: lateH * 3600e3 }] });
const ships = [{ legs: [leg('MAEU', 'INNSA', 0), leg('MAEU', 'INNSA', 48)] }, { legs: Array.from({ length: 8 }, (_, i) => leg('MAEU', 'CNSHA', i < 4 ? 72 : 0)) }] as any;
const p = carrierPerf(ships, 'MAEU', rfq.lanes[0], -1);
ok('with few legs on the lane, lateness comes from the mode', p.basis === 'mode' && p.n === 10 && p.late === 5 && Math.abs(p.daysWhenLate - (48 + 4 * 72) / 24 / 5) < 1e-9);
// shares rounded to 4 decimals (5/12 of 12 shipments) still pass
const r12 = { ...r, lanes: [{ ...r.lanes[0], volume: 12 }], bids: r.bids.map((b) => ({ ...b, capacity: 5 })) };
ok('rounded shares within capacity are not refused', awardErrors(r12 as any, [{ laneKey: lk, partyId: 'MAEU', bidId: 'b_MAEU', share: 0.4167 }, { laneKey: lk, partyId: 'HLCU', bidId: 'b_HLCU', share: 0.4167 }, { laneKey: lk, partyId: 'CMDU', bidId: 'b_CMDU', share: 0.1667 }]).length === 0);
done();
