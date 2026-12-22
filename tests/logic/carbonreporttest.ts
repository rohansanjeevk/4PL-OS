// Emissions reporting and targets (#134): a client's report by mode, lane and carrier with ranges, a target and
// the trend against it, and what moving part of a lane to another mode would save.
import { ok, done } from './_ok';
import { clientReport, projectEmissionTargets, checkTarget, draftTarget, pathAt, trend, targetStatus, modalShift, INTENSITY_RANGE, regionOf, MIN_BASELINE } from '../../src/kernel/carbonreport';
import { chainKg, emissions, shipmentCo2, INTENSITY } from '../../src/kernel/carbon';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { allows } from '../../src/kernel/roles';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 6);
let n = 0;
const leg = (seq: number, party: string, mode: string, from: string, to: string, start: number, days: number) => ({ seq, partyId: party, mode, from, to, details: {}, milestones: [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * D, act: start + days * D }] });
const ship = (client: string, deliveredAt: number, legs: ReturnType<typeof leg>[], weightKg = 6000) =>
  ({ id: `S${++n}`, plan: { clientId: client, weightKg, ref: `R${n}` }, actualDelivery: deliveredAt, legs, modes: [...new Set(legs.map((l) => l.mode))], mitigations: [] }) as unknown as ShipmentState;
const oceanEu = (client: string, at: number, w = 6000) => ship(client, at, [leg(1, 'MAEU', 'ocean', 'INNSA', 'NLRTM', at - 24 * D, 22), leg(2, 'DLV', 'road', 'NLRTM', 'DUS', at - 2 * D, 1)], w);
const airEu = (client: string, at: number, w = 6000) => ship(client, at, [leg(1, 'LH', 'air', 'MAA', 'FRA', at - 3 * D, 1), leg(2, 'DLV', 'road', 'FRA', 'DUS', at - D, 0.5)], w);

const ships: ShipmentState[] = [];
for (let i = 0; i < 10; i++) ships.push(airEu('AUR', now - (5 + i * 2) * D));
for (let i = 0; i < 4; i++) ships.push(oceanEu('AUR', now - (6 + i * 5) * D));
for (let i = 0; i < 8; i++) ships.push(oceanEu('NWA', now - (4 + i * 4) * D));

// 1. the report
const r = clientReport(ships, 'AUR', now - 30 * D, now);
ok('the report counts only the client\'s delivered shipments in the period', r.shipments === 14, String(r.shipments));
const same = emissions(ships, { from: now - 30 * D, to: now, client: 'AUR' });
ok('the total matches the emissions screen for the same client and period', Math.abs(r.total.kg - chainKg(same)) <= 2, `${r.total.kg} vs ${chainKg(same)}`);
ok('the range holds the estimate', r.total.lo < r.total.kg && r.total.hi > r.total.kg);
ok('intensity is per tonne-km with its range', r.intensity.lo < r.intensity.kg && r.intensity.kg < r.intensity.hi && Math.abs(r.intensity.kg - (r.total.kg * 1000) / r.tkm) < 0.2);
const air = r.byMode.find((m) => m.mode === 'air')!;
ok('by mode splits transport from hub handling', air.total.kg === air.transport.kg + air.hubs || Math.abs(air.total.kg - air.transport.kg - air.hubs) <= 1);
ok('the air range follows the published spread', Math.abs(air.transport.hi / air.transport.kg - INTENSITY_RANGE.air[1] / INTENSITY.air) < 0.01);
ok('road legs have no hub handling', r.byMode.find((m) => m.mode === 'road')!.hubs === 0);
ok('lanes are listed with their legs', r.byLane.some((l) => l.mode === 'air' && l.from === 'MAA' && l.to === 'FRA' && l.legs === 10));
ok('carriers carry an intensity', r.byCarrier.every((c) => c.intensity > 0) && r.byCarrier.some((c) => c.partyId === 'LH'));
ok('air is the biggest source for this client', r.byMode[0].mode === 'air');
ok('another client\'s shipments are left out', clientReport(ships, 'NWA', now - 30 * D, now).byMode.every((m) => m.mode !== 'air'));
ok('the report total is the sum of shipment figures', Math.abs(r.total.kg - ships.filter((s) => s.plan.clientId === 'AUR' && s.actualDelivery! >= now - 30 * D).reduce((a, s) => a + chainKg(shipmentCo2(s)), 0)) <= 2);

// 2. targets
const t = { baseFrom: now - 90 * D, baseTo: now, baseIntensity: 400, cutPct: 20, byDate: now + 365 * D };
ok('a sound target passes the checks', checkTarget(t).length === 0);
ok('a cut of 0 or 100% is refused', checkTarget({ ...t, cutPct: 0 }).length > 0 && checkTarget({ ...t, cutPct: 100 }).length > 0);
ok('a target date before the baseline ends is refused', checkTarget({ ...t, byDate: now - D }).length > 0);
const ev = (clientId: string, target: typeof t | null, at: number) => ({ id: `e${at}`, aggregateId: `_et:${clientId}`, shipmentId: '_et', type: 'EMISSIONS_TARGET_SET', clientId, target, occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1' }) as unknown as KernelEvent;
const tm = projectEmissionTargets([ev('AUR', t, 1), ev('NWA', t, 2), ev('NWA', null, 3), ev('KES', { ...t, cutPct: 150 }, 4)]);
ok('the latest target per client stands', tm.get('AUR')?.cutPct === 20 && tm.get('AUR')?.by === 'u1');
ok('a null target removes it', !tm.has('NWA'));
ok('an invalid target is ignored', !tm.has('KES'));
ok('setting a target is for admins', allows('admin', 'EMISSIONS_TARGET_SET') && !allows('contributor', 'EMISSIONS_TARGET_SET'));
const d = draftTarget(ships, 'AUR', now, 25, now + 300 * D);
ok('a drafted target takes its baseline from the last 90 days', d.target !== null && d.target.baseTo === now && d.target.baseFrom === now - 90 * D && d.shipments === 14);
ok('the drafted baseline is the client\'s intensity', d.target !== null && Math.abs(d.target.baseIntensity - clientReport(ships, 'AUR', now - 90 * D, now).intensity.kg) < 1e-9);
ok(`a baseline under ${MIN_BASELINE} shipments gives no target`, draftTarget(ships, 'VEL', now, 25, now + 300 * D).target === null);

// 3. the path and the trend
ok('the path starts at the baseline', pathAt(t, now) === 400);
ok('the path ends at the goal', pathAt(t, now + 400 * D) === 320);
ok('half way along, half the cut', Math.abs(pathAt(t, now + 182.5 * D) - 360) < 1e-9);
const old = { ...t, baseFrom: now - 200 * D, baseTo: now - 110 * D, byDate: now + 255 * D, baseIntensity: 1200 };
const months = trend(ships, 'AUR', now, old);
ok('six months, the last still running', months.length === 6 && months[5].partial && !months[4].partial);
ok('months before the target have no path', months[0].path === null);
ok('months carry their shipments and intensity range', months.filter((m) => m.shipments).every((m) => m.intensity.lo <= m.intensity.kg && m.intensity.hi >= m.intensity.kg));
ok('the shipments in the trend add up', months.reduce((a, m) => a + m.shipments, 0) === 14);
const st = targetStatus(months, old);
ok('the status reads the latest complete month', st.month !== null && !st.month.partial);
ok('the goal is the baseline less the cut', st.goal === 960);
ok('on the path when under it', st.onPath === st.month!.intensity.kg <= st.month!.path!);

// 4. modal shift
ok('Europe counts as one region', regionOf('NL') === regionOf('DE') && regionOf('IN') === 'IN');
const sh = modalShift(ships, 'AUR', now - 30 * D, now, 0.5, now - 180 * D, new Map(), new Map());
const airLane = sh.find((x) => x.base.option.mode === 'air')!;
ok('the client\'s air lane to Europe has a sea option', !!airLane && airLane.options.some((o) => o.alt.option.mode === 'ocean' && o.alt.option.to === 'NLRTM'));
const sea = airLane.options.find((o) => o.alt.option.mode === 'ocean')!;
ok('moving air to sea saves emissions', sea.savedKgMonth.kg > 0);
ok('the saving carries its range, low to high', sea.savedKgMonth.lo < sea.savedKgMonth.kg && sea.savedKgMonth.hi > sea.savedKgMonth.kg);
ok('the saving is per month at the client\'s volume', Math.abs(sea.savedKgMonth.kg - Math.round(airLane.perMonth * 0.5 * (airLane.baseKg.kg - sea.altKg.kg))) <= 1);
ok('sea takes longer: the trade-off is shown', sea.transitDelta !== null && sea.transitDelta > 0);
ok('a sea lane moved to air costs emissions, shown as negative', sh.find((x) => x.base.option.mode === 'ocean')!.options.find((o) => o.alt.option.mode === 'air')!.savedKgMonth.kg < 0);
ok('road legs inside Europe have no other mode to move to', !sh.some((x) => x.base.option.mode === 'road'));
ok('cost stays unknown without rate cards, and is never added to emissions', sea.alt.costInr === null && !('totalInr' in sea));
const none = modalShift(ships, 'AUR', now - 30 * D, now, 0, now - 180 * D, new Map(), new Map());
ok('moving nothing saves nothing', none.every((x) => x.options.every((o) => o.savedKgMonth.kg === 0)));

// 5. one definition per figure
for (const k of ['emissionsReport', 'emissionsTarget', 'modalShift']) ok(`${k} is defined in metrics.ts`, !!OTHER_DEFINITIONS[k]?.definition);
ok('the report definition says the factors are placeholders', OTHER_DEFINITIONS.emissionsReport.definition.includes('placeholder'));

done();
