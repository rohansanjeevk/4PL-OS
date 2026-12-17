// Slotting (#175): locations and their limits, picks and partners from the site's records, the proposal
// (busiest nearest, partners side by side, heavy items on the floor), walking per order, the moves and their
// approval, and a case where pairing beats picks a day alone.
import { ok, done } from './_ok';
import { locations, itemsAt, orderBaskets, partners, propose, byCode, walkPerOrder, pickDistanceOf, movesBetween, projectSlots, slottingErrors, sampleSlots, UPPER_MAX_KG, PAIR_SHARE } from '../../src/kernel/slotting';
import { simulate, sampleSetup, sampleDay } from '../../src/kernel/whtwin';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const now = Date.UTC(2026, 11, 17);
const layout = { docks: 2, staging: 50, aisles: 2, bays: 3, aisleM: 4, bayM: 2 };
const locs = locations(layout);
ok('every bay has a floor and an upper location, nearest first, floor before upper', locs.length === 12 && locs[0].id === 'A01-B01-F' && locs[1].id === 'A01-B01-U' && locs[0].m === 5 && locs.every((l, i) => i === 0 || l.m >= locs[i - 1].m));

// items: picks a day from dispatches at 12 units a line, unit weight from order lines
const pos = (sku: string, daily: number): any => ({ site: 'BHW', sku, description: 'Item ' + sku, daily });
const order = (id: string, lines: [string, number, number][], daysAgo = 5, dest = 'BHW'): any => ({ id, destination: dest, status: 'Open', createdAt: now - daysAgo * D, lines: lines.map(([sku, qty, kg]) => ({ sku, description: sku, qty, weightKg: kg, volumeCbm: 0 })) });
const orders = [order('o1', [['A', 10, 50], ['Z', 1, 2]]), order('o2', [['A', 10, 50], ['Z', 1, 2]]), order('o3', [['B', 2, 100], ['C', 4, 4]]), order('o4', [['A', 5, 25]]), order('o5', [['C', 1, 1]], 200), order('o6', [['A', 1, 5], ['B', 1, 1]], 1, 'GGN')];
const items = itemsAt('BHW', [pos('A', 120), pos('B', 60), pos('C', 36), pos('Z', 12), { ...pos('Q', 999), site: 'GGN' }], orders);
ok('items at the site, busiest first, with picks a day at 12 units a line', items.map((i) => i.sku).join() === 'A,B,C,Z' && items[0].picks === 10 && items[3].picks === 1);
ok(`an item over ${UPPER_MAX_KG} kg a unit is heavy`, items.find((i) => i.sku === 'B')!.heavy && items.find((i) => i.sku === 'B')!.unitKg === 50 && !items.find((i) => i.sku === 'A')!.heavy);
const baskets = orderBaskets('BHW', orders, now);
ok("baskets are the site's orders of the last 90 days", baskets.length === 4 && !baskets.some((b) => b.length === 1 && b[0] === 'C'));
const pairs = partners(baskets);
ok('an item’s most frequent partner and the share of its orders with both', pairs.get('Z')!.sku === 'A' && pairs.get('Z')!.share === 1 && Math.abs(pairs.get('A')!.share - 2 / 3) < 1e-9 && pairs.get('B')!.sku === 'C');

// the proposal
const prop = propose(items, locs, pairs);
ok('the busiest item goes nearest', prop.get('A') === 'A01-B01-F');
ok('its frequent partner goes in the next location after it', prop.get('Z') === 'A01-B01-U');
ok('a heavy item never goes on an upper level', !prop.get('B')!.endsWith('-U'));
ok('no two items share a location, and the proposal passes the checks', new Set(prop.values()).size === prop.size && slottingErrors(prop, locs, items).length === 0);
ok('the checks catch two items in one place, an unknown place and a heavy item upstairs', slottingErrors(new Map([['A', 'A01-B01-F'], ['C', 'A01-B01-F'], ['Z', 'X9'], ['B', 'A01-B02-U']]), locs, items).length === 3);
const tiny = locations({ ...layout, aisles: 1, bays: 1 });
ok('items beyond the locations are left out, not squeezed in', propose(items, tiny, pairs).size === 2);

// walking per order: out to the furthest item and back
ok('walking per order is twice the furthest item, averaged over orders', walkPerOrder([['A', 'Z']], prop, locs) === 10 && walkPerOrder([], prop, locs) === 0);
const code = byCode(items, locs);
ok('with no slotting recorded, items sit in item-code order from the nearest location', code.get('A') === 'A01-B01-F' && code.get('B') === 'A01-B02-F' && code.get('C') === 'A01-B01-U');
ok('the proposal walks less per order than item-code order', walkPerOrder(baskets, prop, locs) < walkPerOrder(baskets, code, locs));
// pairing can lengthen the average walk per pick while shortening the walk per order: busiest-first alone never does
ok('busiest first alone never lengthens the average walk to a pick', pickDistanceOf(items, propose(items, locs, pairs, false), locs) <= pickDistanceOf(items, code, locs));

// pairing beats picks a day alone: two pairs ordered together, a lone busy item between them in rank
const wide = locations({ ...layout, aisles: 6, bays: 6 });
const pi = itemsAt('BHW', [pos('P1', 120), pos('X', 110), pos('X2', 100), pos('X3', 90), pos('P2', 12)], []);
const pb = Array.from({ length: 30 }, () => ['P1', 'P2']).concat(Array.from({ length: 5 }, () => ['X']), Array.from({ length: 5 }, () => ['X2']), Array.from({ length: 5 }, () => ['X3']));
const pp = partners(pb);
const withPairs = propose(pi, wide, pp, true);
const velocityOnly = propose(pi, wide, pp, false);
ok('placing partners together walks less than picks a day alone', walkPerOrder(pb, withPairs, wide) < walkPerOrder(pb, velocityOnly, wide), `${walkPerOrder(pb, withPairs, wide)} vs ${walkPerOrder(pb, velocityOnly, wide)}`);
ok(`a partner below a fifth of the item's orders is not pulled alongside`, propose(pi, wide, new Map([['P1', { sku: 'P2', share: PAIR_SHARE - 0.01 }]])).get('P2') === velocityOnly.get('P2'));

// moves and approval
const mv = movesBetween(code, prop);
ok('moves list only items whose place changes', mv.every((m) => code.get(m.sku) !== m.to) && mv.length > 0 && !movesBetween(prop, prop).length);
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_slot', shipmentId: '_slot', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const rec = E({ type: 'SLOTS_RECORDED', site: 'BHW', slots: Object.fromEntries(code) });
const ap = E({ type: 'SLOTTING_APPROVED', site: 'BHW', ref: 's1', moves: mv });
let st = projectSlots([rec, ap]);
ok('an approved re-slot waits, and the current slotting does not change until it is done', st.pending.get('BHW')!.moves.length === mv.length && st.current.get('BHW')!.get('Z') === code.get('Z') && st.pending.get('BHW')!.by === 'u');
ok('a second approval while one is waiting is ignored', projectSlots([rec, ap, E({ type: 'SLOTTING_APPROVED', site: 'BHW', ref: 's2', moves: mv.slice(0, 1) })]).pending.get('BHW')!.ref === 's1');
st = projectSlots([rec, ap, E({ type: 'SLOTTING_CLOSED', site: 'BHW', ref: 's1', outcome: 'done' })]);
ok('recorded as done, the moves become the current slotting', !st.pending.has('BHW') && [...prop].every(([sku, loc]) => st.current.get('BHW')!.get(sku) === loc));
ok('cancelled, nothing changes', projectSlots([rec, ap, E({ type: 'SLOTTING_CLOSED', site: 'BHW', ref: 's1', outcome: 'cancelled' })]).current.get('BHW')!.get('Z') === code.get('Z'));
ok('anyone who can write can approve a re-slot; a viewer cannot', allows('contributor', 'SLOTTING_APPROVED') && !allows('viewer', 'SLOTTING_APPROVED'));

// sample and the twin
const ss = sampleSlots(items, locs);
ok('a sample slotting places every item once, within the limits, the same each time', ss.size === items.length && slottingErrors(ss, locs, items).length === 0 && JSON.stringify([...sampleSlots(items, locs)]) === JSON.stringify([...ss]));
const su = sampleSetup('BHW', 3000, 400, 0);
const day = sampleDay(3000, 400, 1);
ok('the twin takes a pick distance worked out from a slotting', simulate(su, day, { pickM: 10 }).busy.pick.mid < simulate(su, day, { pickM: 80 }).busy.pick.mid && simulate(su, day, { pickM: 10 }).pickDistanceM === 10);
done();
