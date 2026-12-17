// Targets on any measure (#205): targets set and removed by an admin, standing from the forecast's range,
// client on-time targets read from where they are kept, and at-risk events once per target per week.
import { ok, done } from './_ok';
import { projectMTargets, standing, views, newRisks, tKey, sliceRows } from '../../src/kernel/mtargets';
import { weekOf } from '../../src/kernel/mforecast';
import { allows } from '../../src/kernel/roles';

const D = 864e5;
const W = 7 * D;
const now = Date.UTC(2026, 11, 17, 12);
let seed = 11;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
let id = 0;
const book = (p: number, carrier: string, client: string, perWeek = 40) => {
  const out: any[] = [];
  for (let w = 1; w <= 26; w++)
    for (let i = 0; i < perWeek; i++) {
      const on = r() < p;
      out.push({ id: `x${id++}`, s: { plan: { clientId: client, origin: 'A', destination: 'B' } }, onTime: on, delayH: on ? -2 : 30, costInr: 100, kg: 10, co2Kg: 1, tkm: 10, exceptions: on ? 0 : 1, mode: 'road', carrier, deliveredAt: weekOf(now) - w * W + 2 * D + Math.floor(r() * 3 * D) });
    }
  return out;
};
const rows = [...book(0.95, 'GOOD', 'KES'), ...book(0.6, 'BAD', 'AUR')];
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_t', shipmentId: '_t', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const T = (measure: string, dim: string, key: string, value: number) => E({ type: 'MEASURE_TARGET_SET', target: { measure, dim, key, value } });

// setting and removing
const ev = [T('onTime', 'carrier', 'GOOD', 0.9), T('onTime', 'carrier', 'BAD', 0.9), T('exceptions', 'all', '', 0.2), T('onTime', 'carrier', 'X', 1.4), T('shipments', 'all', '', 10), T('onTime', 'all', 'KES', 0.9)];
let p = projectMTargets(ev);
ok('targets are kept per measure and slice', p.targets.size === 3 && p.targets.get('onTime|carrier|GOOD')!.by === 'u');
ok('a share above 100%, a measure with no better direction, or a key on the whole book is refused', !p.targets.has('onTime|carrier|X') && !p.targets.has('shipments|all|') && !p.targets.has('onTime|all|KES'));
ok('removing a target takes it off', !projectMTargets([...ev, E({ type: 'MEASURE_TARGET_REMOVED', measure: 'onTime', dim: 'carrier', key: 'BAD' })]).targets.has('onTime|carrier|BAD'));
ok('only an admin sets or removes targets', !allows('contributor', 'MEASURE_TARGET_SET') && allows('admin', 'MEASURE_TARGET_SET') && !allows('contributor', 'MEASURE_TARGET_REMOVED'));

// standing from the forecast
const good = standing(rows, { measure: 'onTime', dim: 'carrier', key: 'GOOD', value: 0.85 }, now);
const bad = standing(rows, { measure: 'onTime', dim: 'carrier', key: 'BAD', value: 0.9 }, now);
const near = standing(rows, { measure: 'onTime', dim: 'carrier', key: 'GOOD', value: 0.95 }, now);
ok('a target well below a steady 95% is likely to be met', good.standing === 'likely' && good.ahead!.lo >= 0.85, JSON.stringify(good.ahead));
ok('a 90% target for a carrier running at 60% is unlikely', bad.standing === 'unlikely', JSON.stringify(bad.ahead));
ok('a target inside the range is uncertain', near.standing === 'uncertain', JSON.stringify(near.ahead));
ok('lower is better for exceptions: at most the target', standing(rows, { measure: 'exceptions', dim: 'carrier', key: 'GOOD', value: 0.5 }, now).standing === 'likely' && standing(rows, { measure: 'exceptions', dim: 'carrier', key: 'BAD', value: 0.05 }, now).standing === 'unlikely');
ok('the last 4 weeks’ actual is shown beside it', Math.abs(good.last4! - 0.95) < 0.06 && sliceRows(rows, { dim: 'carrier', key: 'GOOD' }).length === 26 * 40);
ok('with no forecast the standing is not known', standing(rows, { measure: 'onTime', dim: 'carrier', key: 'NONE', value: 0.9 }, now).standing === 'unknown');

// client on-time targets read from where they are kept
p = projectMTargets(ev);
const v = views(rows, p.targets, [{ clientId: 'AUR', value: 0.9, source: 'set' }, { clientId: 'KES', value: 0.92, source: 'default' }, { clientId: 'NOSHIP', value: 0.9, source: 'set' }], now);
ok('each client’s on-time target comes from the SLA budget or the default, once', v.filter((x) => x.measure === 'onTime' && x.dim === 'client').length === 2 && v.find((x) => x.key === 'AUR')!.source === 'SLA budget' && v.find((x) => x.key === 'KES')!.source === 'client default');
ok('unlikely targets come first', v[0].standing === 'unlikely');

// at risk once per target per week
const risks = newRisks(v, p.risks, now);
ok('every unlikely target is flagged at risk this week, with the forecast that put it there', risks.length === v.filter((x) => x.standing === 'unlikely').length && risks.every((x: any) => x.week === weekOf(now) && x.mid < x.target));
const flagged = projectMTargets([...ev, ...risks.map((x) => E(x))]);
ok('and not flagged twice in one week', newRisks(v, flagged.risks, now).length === 0 && newRisks(v, flagged.risks, now + W).length === risks.length);
ok('the key names the measure, slice and value holder', tKey({ measure: 'onTime', dim: 'client', key: 'AUR' }) === 'onTime|client|AUR');
done();
