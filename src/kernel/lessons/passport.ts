// Battery passport preparation (#1037): one lesson and its practice case, a delivered export of practice battery packs
// with a hole in its custody chain. Every event is simulated, dated before the lesson begins, and sandbox only.
import { SITUATIONS, type LessonStep, type Situation, type SituationInput, type Track } from '../academy';
import { evtId, H } from '../ids';
import { PRACTICE_BATTERIES } from '../passportlink';
import { readingsId, type ReadingColumns } from '../sensors';
import type { KernelEvent } from '../types';
import { practiceShip } from './opscases';
import { openShipment } from './opsteps';
import { question } from './steps';

export const BATTERY_LESSON = 'battery-passport';

export function batteryExport(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'EXP_OCEAN_EU', clientId: 'VEL', anchor: { leg: 2, code: 'DELIVERED', at: s.now - 24 * H }, doneUpTo: s.now - 20 * H, pieces: 24 });
  const [sku, description] = Object.entries(PRACTICE_BATTERIES)[0];
  const line = ship.plan.lines![0];
  ship.plan.lines = [{ ...line, sku, description, qty: 24 }];
  const [first, ocean, last] = ship.plan.legs;
  const oceanEnd = ocean.milestones[ocean.milestones.length - 1].code;
  const firstEnd = first.milestones[first.milestones.length - 1].code;
  // the hole: nobody recorded the end of the ocean leg
  const events = ship.events
    .filter((e) => !(e.type === 'MILESTONE' && e.legSeq === ocean.seq && e.code === oceanEnd))
    .map((e) => (e.type === 'MILESTONE' && e.legSeq === first.seq && e.code === firstEnd ? { ...e, pod: true } : e));
  const at = (seq: number) => events.flatMap((e) => (e.type === 'MILESTONE' && e.legSeq === seq ? [e.at] : []));
  const base = { aggregateId: ship.id, shipmentId: ship.id, source: 'sim' as const, actor: 'sim' };
  const created = events[0].recordedAt;
  events.push({ ...base, id: evtId('sim', 'lesson-limits', ship.id), type: 'SENSOR_LIMITS_SET', occurredAt: created, recordedAt: created, scope: 'shipment', key: ship.id, limits: { tempMinC: 0, tempMaxC: 35, shockMaxG: 5 } } as KernelEvent);
  const upload = (seq: number, tempC: number[], shockG: number[]) => {
    const start = Math.min(...at(seq));
    const span = Math.max(...at(seq)) - start;
    const readings: ReadingColumns = { t: tempC.map((_, i) => Math.round(start + (span * (i + 1)) / (tempC.length + 1))), tempC, shockG };
    const seen = readings.t[readings.t.length - 1];
    const deviceId = `SIM-${ship.id.slice(-6)}`;
    events.push({ ...base, id: readingsId(ship.id, deviceId, readings), type: 'SENSOR_READINGS', occurredAt: seen, recordedAt: Math.min(seen + 60_000, s.now - 60_000), deviceId, provider: 'sample', readings } as KernelEvent);
  };
  upload(first.seq, [29, 38, 31], [1.2, 0.8, 1]);
  upload(last.seq, [9, 8, 10], [1, 7, 0.9]);
  return { events, facts: { shipmentId: ship.id, ref: ship.ref, sku, gapLeg: ocean.seq } };
}
SITUATIONS['battery-export'] = batteryExport;

const show: LessonStep['show'] = { route: 'shipments', open: 'shipment', click: ['Documents'], target: 'Battery passport' };
export const PASSPORT_TRACK: Track = {
  id: 'product-passports',
  title: 'Product passports',
  blurb: 'Prepare a logistics provider’s part of an EU [[battery passport]], and see what only others can supply.',
  badge: 'Passport preparer',
  lessons: [
    {
      id: BATTERY_LESSON,
      title: 'A battery passport preparation file',
      minutes: 4,
      why: 'From 18 February 2027 many batteries sold in the EU need a [[battery passport]]. The business that sells the battery there keeps it, not the logistics provider. What a logistics provider can add is its [[chain of custody]]: who held the goods, when, and in what condition. Your practice case is a delivered export of battery packs.',
      situation: 'battery-export',
      steps: [
        openShipment(),
        question(
          'gap',
          'Prepare the passport file. Which leg has no recorded time of handing the goods on?',
          'On the Documents tab, scroll to “Battery passport” and press “Prepare passport file”. Read “Gaps in the custody chain”.',
          'Leg 2, the ocean leg',
          ['Leg 1, the truck to the port', 'Leg 3, the truck to the client', 'None: the chain is complete'],
          { show },
        ),
        question(
          'maker',
          'What does the file show for the battery’s chemistry?',
          'Open “What others must supply” and find point 12.',
          'Missing: the manufacturer supplies it',
          ['Lithium iron phosphate', 'A guess from the item code', 'The usual chemistry for a car'],
          { show },
        ),
        question(
          'status',
          'Can this file be used as the battery’s passport?',
          'Read the label at the top of the file.',
          'No: it is a preparation file, not a registered passport',
          ['Yes, once it is printed', 'Yes, its QR code registers it', 'Yes, if there are no gaps'],
          { show },
        ),
      ],
      wrap: 'Close a gap by recording the missing step or proof on the shipment, then prepare the file again. Send the missing list to the client: the manufacturer and the business placing the battery on the market hold those facts.',
    },
  ],
};
