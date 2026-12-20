// Disruption delays learned from history (#464): completed legs a disruption kind was recorded on against
// similar legs with none, per kind, lane or place, and month. Enough history shows a learned delay with its
// range beside the assumption and changes nothing until an admin adopts it; too little keeps the assumption
// and says so. Seeded history covers both, and the scenario wrapper says which figure it used.
import { ok, done } from './_ok';
import {
  MIN_DISRUPTION_CASES,
  adoptionEvent,
  learnedDisruptionDelay,
  legDelayHistory,
  mayAdopt,
  monthOf,
  projectAdoptedDelays,
  withLearnedDelays,
  type LearnedQuery,
} from '../../src/kernel/learndisruption';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { roleFor } from '../../src/kernel/roles';
import type { StressDef } from '../../src/kernel/stress';
import type { DisruptionKind, KernelEvent, Mode, ShipmentState } from '../../src/kernel/types';

const H = 36e5,
  D = 864e5;
// a leg planned to start 10 July 2026 (India time) unless a month is given; delay carried in and added apart
let n = 0;
const ship = (o: { mode?: Mode; from?: string; to?: string; month?: number; carriedH?: number; addedH: number; kinds?: DisruptionKind[]; plannedH?: number; complete?: boolean }): ShipmentState => {
  const start = Date.UTC(2026, (o.month ?? 7) - 1, 10, 4, 30) + (n % 5) * D;
  const plannedH = o.plannedH ?? 200;
  const carried = (o.carriedH ?? 0) * H;
  const id = `s${n++}`;
  return {
    id,
    plan: { ref: id, clientId: 'KES', origin: o.from ?? 'SGSIN', destination: o.to ?? 'INNSA', weightKg: 1000 },
    modes: [o.mode ?? 'ocean'],
    plannedEta: start + plannedH * H,
    actualDelivery: start + plannedH * H + carried + o.addedH * H,
    legs: [
      {
        seq: 1,
        mode: o.mode ?? 'ocean',
        from: o.from ?? 'SGSIN',
        to: o.to ?? 'INNSA',
        partyId: 'MAEU',
        status: 'done',
        milestones: [
          { code: 'DEPARTED', plannedAt: start, locationId: o.from ?? 'SGSIN', act: start + carried },
          { code: 'ARRIVED', plannedAt: start + plannedH * H, locationId: o.to ?? 'INNSA', ...(o.complete === false ? {} : { act: start + plannedH * H + carried + o.addedH * H }) },
        ],
      },
    ],
    disruptions: (o.kinds ?? []).map((kind) => ({ type: 'DISRUPTION', kind, legSeq: 1, hours: o.addedH, note: '' })),
  } as unknown as ShipmentState;
};
const query: LearnedQuery = { kind: 'PORT_CONGESTION', place: 'INNSA', mode: 'ocean', month: 7, assumedH: 110, assumedText: '110 h at the peak at Nhava Sheva, a round figure for a stoppage' };

// ---------- history: the delay a leg added, not the delay it carried in ----------
const carried = legDelayHistory([ship({ carriedH: 100, addedH: 2, kinds: ['PORT_CONGESTION'] }), ship({ addedH: 5, complete: false })]);
ok('a completed leg counts the delay it added, not the delay carried in', carried.length === 1 && carried[0].addedH === 2 && carried[0].kinds.join() === 'PORT_CONGESTION' && carried[0].lane === 'SGSIN>INNSA');
ok('the month is the planned start in India time', monthOf(Date.UTC(2026, 6, 31, 19)) === 8 && carried[0].month === 7);

// ---------- too little history: the assumption is kept and labelled ----------
const few = legDelayHistory([
  ...Array.from({ length: 3 }, (_, i) => ship({ addedH: 38 + i, kinds: ['PORT_CONGESTION'] })),
  ...Array.from({ length: 12 }, (_, i) => ship({ addedH: i % 3 })),
]);
const kept = learnedDisruptionDelay(few, query);
ok('below the minimum there is no learned figure and the assumption is used', kept.status === 'assumed' && kept.learnedH == null && kept.source === 'assumption' && kept.usedH === 110 && !mayAdopt(kept));
ok('and the screen says so, with the counts and the minimum', /Assumption kept: 110 h/.test(kept.text) && /Too little history/.test(kept.text) && kept.text.includes(`3 completed legs with port congestion recorded`) && kept.text.includes(`${MIN_DISRUPTION_CASES} of each are needed`), kept.text);

// ---------- enough history: learned beside the assumption ----------
const seeded = legDelayHistory([
  ...Array.from({ length: 12 }, (_, i) => ship({ addedH: 36 + (i % 5), kinds: ['PORT_CONGESTION'] })), // median 37.5
  ...Array.from({ length: 12 }, (_, i) => ship({ addedH: i % 3 })), // median 1
  // none of these may count for July at Nhava Sheva by sea: another month, another port, another mode, another disruption
  ...Array.from({ length: 12 }, () => ship({ addedH: 90, kinds: ['PORT_CONGESTION'], month: 8 })),
  ...Array.from({ length: 12 }, () => ship({ addedH: 90, kinds: ['PORT_CONGESTION'], to: 'INMUN' })),
  ...Array.from({ length: 12 }, () => ship({ addedH: 90, kinds: ['WEATHER'] })),
  ...Array.from({ length: 12 }, () => ship({ addedH: 90, mode: 'road', from: 'PNQ', kinds: ['PORT_CONGESTION'] })),
]);
const learned = learnedDisruptionDelay(seeded, query);
ok('matching is exact: kind, place, mode and month, unexposed means no disruption at all', learned.exposedN === 12 && learned.unexposedN === 12, `${learned.exposedN}/${learned.unexposedN}`);
ok('the learned delay is the median difference, with a range around it', learned.status === 'learned' && learned.learnedH === 36.5 && learned.lo != null && learned.hi != null && learned.lo <= 36.5 && learned.hi >= 36.5 && learned.exposed?.value === 37.5 && learned.unexposed?.value === 1, JSON.stringify(learned));
ok('change() calls it a real increase, so an admin may adopt it', learned.real && learned.change?.verdict === 'worse' && mayAdopt(learned));
ok('until adopted, scenarios still use the assumption and say so', learned.source === 'assumption' && learned.usedH === 110 && /Assumption in use: 110 h/.test(learned.text) && /Learned from history beside it: 36.5 h \(range/.test(learned.text) && /An admin can adopt it/.test(learned.text), learned.text);

// ---------- enough history, no real difference: shown, not adoptable ----------
const flat = legDelayHistory([
  ...Array.from({ length: 12 }, (_, i) => ship({ addedH: 10 + (i % 5), kinds: ['PORT_CONGESTION'] })),
  ...Array.from({ length: 12 }, (_, i) => ship({ addedH: 10 + (i % 5) })),
]);
const notReal = learnedDisruptionDelay(flat, query);
ok('a difference within chance is shown beside the assumption but cannot be adopted', notReal.status === 'learned' && !notReal.real && !mayAdopt(notReal) && adoptionEvent(notReal) === null && /not clearly more than chance/.test(notReal.text), notReal.text);

// ---------- adoption: an admin event, projected, retiring returns to the assumption ----------
ok('adopting is admin-only in the page; retiring is not', roleFor('DISRUPTION_DELAY_ADOPTED') === 'admin' && roleFor('DISRUPTION_DELAY_RETIRED') === 'contributor');
let at = 1000;
const E = (x: Record<string, unknown>) => ({ id: `e${at}`, aggregateId: '_dd', shipmentId: '_dd', occurredAt: at, recordedAt: at++, source: 'manual', actor: 'admin-1', ...x }) as unknown as KernelEvent;
const adopt = adoptionEvent(learned)!;
const adopted = projectAdoptedDelays([E(adopt as unknown as Record<string, unknown>)]);
ok('the adoption event keeps its counts and range', adopted.get(learned.key)?.learnedH === 36.5 && adopted.get(learned.key)?.exposedN === 12 && adopted.get(learned.key)?.by === 'admin-1');
const inUse = learnedDisruptionDelay(seeded, query, adopted);
ok('once adopted the learned figure is the one used, and the text says so', inUse.source === 'learned-adopted' && inUse.usedH === 36.5 && /Learned delay in use: 36.5 h/.test(inUse.text) && /instead of the assumption/.test(inUse.text), inUse.text);
const retired = projectAdoptedDelays([E(adopt as unknown as Record<string, unknown>), E({ type: 'DISRUPTION_DELAY_RETIRED', key: learned.key, reason: 'Back to the assumption' })]);
ok('retiring it returns to the assumption', retired.size === 0 && learnedDisruptionDelay(seeded, query, retired).source === 'assumption');
const bogus = projectAdoptedDelays([
  E({ ...adopt, exposedN: 3 }),
  E({ ...adopt, verdict: 'unclear' }),
  E({ ...adopt, learnedH: -5 }),
  E({ ...adopt, key: 'PORT_CONGESTION|INMUN|ocean|7' }),
]);
ok('an adoption below the minimum, without a real increase, or not holding together adopts nothing', bogus.size === 0);

// ---------- a scenario says which it used, and uses the adopted figure ----------
const strike: StressDef = {
  id: 'strike-innsa',
  name: 'Nhava Sheva port strike',
  shape: 'A five-day stoppage',
  days: 5,
  effects: (i) => [{ kind: 'port', loc: 'INNSA', start: i.start, end: i.start + 5 * D, hours: 110 }],
  params: () => [{ label: 'Effect', value: 'arrivals 82 to 138 h later at the peak' }],
  assumes: ['No freight is diverted to another port.'],
};
const july = Date.UTC(2026, 6, 15, 4, 30);
const beforeAdopt = withLearnedDelays(strike, seeded, new Map(), { sampleStart: july });
ok('before adoption the scenario keeps the assumed hours and states the basis', beforeAdopt.effects({ start: july })[0].kind === 'port' && (beforeAdopt.effects({ start: july })[0] as { hours: number }).hours === 110 && beforeAdopt.params({ start: july }).some((p) => p.label === 'Delay basis' && /Assumption in use/.test(p.value)));
const afterAdopt = withLearnedDelays(strike, seeded, adopted, { sampleStart: july });
ok('after adoption the scenario uses the learned hours and states the basis', (afterAdopt.effects({ start: july })[0] as { hours: number }).hours === 36.5 && afterAdopt.params({ start: july }).some((p) => p.label === 'Delay basis' && /Learned delay in use: 36.5 h/.test(p.value)));
const august = Date.UTC(2026, 7, 15, 4, 30);
ok('an adoption for July does not move an August scenario', (afterAdopt.effects({ start: august })[0] as { hours: number }).hours === 110 && afterAdopt.params({ start: august }).some((p) => /Assumption in use|Assumption kept/.test(p.value)));
const thin = withLearnedDelays(strike, few, new Map(), { sampleStart: july });
ok('with too little history the scenario keeps the assumption and labels it', (thin.effects({ start: july })[0] as { hours: number }).hours === 110 && thin.params({ start: july }).some((p) => /Assumption kept/.test(p.value) && /Too little history/.test(p.value)));

// ---------- named road legs: learned hours become a share of the lane's typical planned hours ----------
const roadSeeded = legDelayHistory([
  ...Array.from({ length: 10 }, (_, i) => ship({ mode: 'road', from: 'PNQ', to: 'INNSA', plannedH: 10, addedH: 4 + (i % 3), kinds: ['WEATHER'] })),
  ...Array.from({ length: 10 }, (_, i) => ship({ mode: 'road', from: 'PNQ', to: 'INNSA', plannedH: 10, addedH: i % 2 })),
]);
const rain: StressDef = {
  id: 'weather:wx-1',
  name: 'Heavy rain (orange) on Pune district',
  shape: 'Warned by IMD',
  days: 3,
  effects: (i) => [{ kind: 'roadlegs', legs: ['PNQ>INNSA'], start: i.start, end: i.start + 3 * D, factor: 0.25 }],
  params: () => [{ label: 'Roads', value: '1 road leg: the hours driven inside the window take 15 to 35% longer' }],
  assumes: ['The warning is right about where and when.'],
};
const roadLearned = learnedDisruptionDelay(roadSeeded, { kind: 'WEATHER', lane: 'PNQ>INNSA', mode: 'road', month: 7, assumedH: 2.5, assumedText: 'road legs Pune plant to Nhava Sheva taking 25% longer, assumed by weather kind and level' });
ok('a road lane learns weather delay in hours beside the assumed share', roadLearned.status === 'learned' && roadLearned.real && roadLearned.plannedMedianH === 10, roadLearned.text);
const roadAdopted = projectAdoptedDelays([E(adoptionEvent(roadLearned) as unknown as Record<string, unknown>)]);
const rainAfter = withLearnedDelays(rain, roadSeeded, roadAdopted, { portKind: 'WEATHER', sampleStart: july });
const roadEffect = rainAfter.effects({ start: july })[0] as { factor: number };
ok('adopted road hours run as that share of the lane’s typical planned hours', Math.abs(roadEffect.factor - (roadLearned.learnedH ?? 0) / 10) < 1e-9 && rainAfter.params({ start: july }).some((p) => /Learned delay in use/.test(p.value)), JSON.stringify(roadEffect));

// ---------- the definition is stated once ----------
ok('the figure is defined in metrics.ts with its minimum, range and adoption rule', /at least 8 legs on each side/.test(OTHER_DEFINITIONS.disruptionDelay?.definition ?? '') && /DISRUPTION_DELAY_ADOPTED/.test(OTHER_DEFINITIONS.disruptionDelay?.definition ?? '') && /never added to a measured delay/.test(OTHER_DEFINITIONS.disruptionDelay?.definition ?? ''));

done();
