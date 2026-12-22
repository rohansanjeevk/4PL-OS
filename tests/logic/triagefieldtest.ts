// The triage field (#1080): what each exception's place means, what a selection has at stake, and how marks are laid out.
import { ok, done } from './_ok';
import { dayMoreInr, layoutField, marksIn, nextMark, stakeOf, triageField } from '../../src/kernel/triagefield';
import { shipSla } from '../../src/kernel/sla';

const H = 3600_000;
const now = 1_800_000_000_000;
const ship = (id: string, driftH = 0, delivered = false) => ({ id, driftH, modes: ['ocean'], legs: [{ mode: 'ocean', from: 'A', to: 'B' }], plan: { ref: id, clientId: 'none' }, actualDelivery: delivered ? now : undefined }) as any;
const exc = (id: string, sid: string, ackH: number, resolveH: number, state = 'open', more = {}) => ({ id, shipmentId: sid, rule: 'ETA_DRIFT', title: id, detail: '', severity: 'high', legSeq: 1, openedAt: now - H, ackDueAt: now + ackH * H, resolveDueAt: now + resolveH * H, state, comments: [], ...more }) as any;
const terms = { perDay: 1000, perLate: 500, parts: [], assumed: false };
const grace = shipSla(ship('x')).etaDriftH;

ok('on time: one day late, once and per day', dayMoreInr(ship('a'), terms) === 1500);
ok('three days past its allowance: four days', dayMoreInr(ship('a', grace + 72), terms) === 4500);
ok('running early counts as on time', dayMoreInr(ship('a', -100), terms) === 1500);
ok('the cap holds', dayMoreInr(ship('a', grace + 720), { ...terms, cap: 5000 }) === 5000);
ok('a delivered shipment has nothing more at stake', dayMoreInr(ship('a', 500, true), terms) === null);

const ships = new Map(['a', 'b', 'c', 'd'].map((id, i) => [id, ship(id, i * 48, id === 'd')]));
const rows = [
  exc('e1', 'a', 5, 50),
  exc('e2', 'b', -3, 20, 'acknowledged', { incidentId: 'inc:1' }),
  exc('e3', 'c', -9, 40, 'open', { incidentId: 'inc:1' }),
  exc('e4', 'd', 2, 9, 'open', { incidentId: 'inc:2' }),
  exc('e5', 'a', 1, 2, 'resolved'),
  exc('e6', 'a', 30, 60),
];
const f = triageField(rows, ships, () => terms as any, now);
ok('only live exceptions are drawn', f.marks.length === 5 && !f.marks.some((m) => m.x.id === 'e5'));
ok('the running clock is used: acknowledge while open, resolve after', f.marks.find((m) => m.x.id === 'e1')!.leftH === 5 && f.marks.find((m) => m.x.id === 'e2')!.leftH === 20);
ok('nearest its clock first', f.marks[0].x.id === 'e3');
ok('a cause ties two or more; one alone is no group', f.causes.length === 1 && f.causes[0].ids.length === 2 && f.marks.find((m) => m.x.id === 'e4')!.cause === undefined);
const cut = triageField(rows, ships, () => terms as any, now, 2);
ok('past the cap the nearest are kept and the rest counted', cut.marks.length === 2 && cut.left === 3);
const st = stakeOf(f.marks.filter((m) => m.x.shipmentId === 'a' || m.x.shipmentId === 'd'));
ok('a selection counts each shipment once', st.ships === 2 && st.inr === 1500, JSON.stringify(st));

const box = { w: 800, h: 250, l: 50, r: 20, t: 12, b: 24 };
const lay = layoutField(f.marks, box);
const at = (id: string) => lay.pts.find((p) => p.m.x.id === id)!;
ok('time runs left to right through now', at('e3').px < lay.nowX && at('e4').px > lay.nowX && at('e2').px > at('e1').px);
ok('more at stake sits higher', at('e3').py < at('e1').py);
ok('nothing at stake sits on its own line below the rest', lay.noneY != null && lay.pts.every((p) => p.m.stake || p.py > Math.max(...lay.pts.filter((q) => q.m.stake).map((q) => q.py))));
const pile = (from: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...f.marks.find((m) => m.x.id === from)!, x: exc(`m${i}`, 'a', 5, 5) }));
const many = pile('e1', 60);
const lm = layoutField(many, box);
const none = layoutField(pile('e4', 40), box);
const gapsOf = (l: typeof lm) => l.pts.flatMap((p, i) => l.pts.slice(i + 1).map((q) => Math.hypot(p.px - q.px, p.py - q.py)));
const gaps = [...gapsOf(lm), ...gapsOf(none)];
ok('marks in one place are nudged apart', gaps.every((g) => g >= 10), `closest ${Math.min(...gaps).toFixed(1)}`);
ok('nudging stays near and inside the box', lm.pts.every((p) => p.px >= box.l && p.px <= box.w - box.r && p.py >= box.t && p.py <= box.h - box.b && Math.hypot(p.px - lm.pts[0].px, p.py - lm.pts[0].py) < 85));
ok('the same exceptions land in the same places', JSON.stringify(layoutField(many, box).pts.map((p) => [p.px, p.py])) === JSON.stringify(lm.pts.map((p) => [p.px, p.py])));
ok('an empty field does not fail', layoutField([], box).pts.length === 0);
ok('arrow keys move in their direction and stop at the edge', nextMark(lay.pts, 'e4', 'left') === 'e3' && nextMark(lay.pts, 'e3', 'left') === 'e3' && nextMark(lay.pts, null, 'up') !== null);
ok('a dragged box picks what is in it, either way round', marksIn(lay.pts, { x: 800, y: 250 }, { x: lay.nowX, y: 0 }).length === 4);
done();
