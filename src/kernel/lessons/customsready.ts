// The Academy lesson on customs papers before arrival (#1186), in the Ocean and air track, and its practice case: a
// container from Jebel Ali four days from Mundra, its packing list three packages short and no certificate of origin.
import type { Lesson, Situation, SituationInput } from '../academy';
import { SITUATIONS } from '../academy';
import type { KernelEvent } from '../types';
import { evtId, D, H } from '../ids';
import { practiceImportPapers } from '../customsready';
import { practiceShip } from './opscases';
import { did } from './opsteps';
import { question } from './steps';

export function customsPapersCase(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'IMP_OCEAN_AE', clientId: 'KES', anchor: { leg: 0, code: 'ARRIVED', at: s.now + 4 * D }, doneUpTo: s.now - 2 * H });
  const at = s.now - 2 * H;
  const docs = practiceImportPapers(ship);
  const attached = docs.map((doc, i) => ({ id: evtId('sim', 'doc', ship.id, doc.sha256), aggregateId: ship.id, shipmentId: ship.id, occurredAt: at + i, recordedAt: at + i, source: 'sim', actor: 'sim', type: 'DOC_ATTACHED', doc }) as KernelEvent);
  return { events: [...ship.events, ...attached], facts: { shipmentId: ship.id, ref: ship.ref, packingId: docs[2].id, packingName: docs[2].name } };
}
SITUATIONS['customs-papers'] = customsPapersCase;

const show = { route: 'audit', click: ['Customs papers'] };
export const CUSTOMS_READY_LESSON: Lesson = {
  id: 'oa-customs-papers',
  title: 'Customs papers before the ship arrives',
  why: 'A container whose papers are wrong waits in the port, and [[demurrage]] starts when its [[free time]] ends. The time to find out is while it is still at sea. Your practice container is four days from Mundra with a made-up bill, invoice and packing list.',
  minutes: 5,
  situation: 'customs-papers',
  steps: [
    question(
      'differs',
      (f) => `Open Audit → Customs papers and find ${f.ref}. What do its papers disagree about?`,
      'Press the shipment’s row to open it. The line that ends “the papers differ” names the field, each value and the paper it is on.',
      'The number of packages',
      ['The gross weight', 'The shipper', 'The HS code'],
      { show },
    ),
    question(
      'certificate',
      'The [[certificate of origin]] is not here either. What happens without it?',
      'Read the line under “Certificate of origin not here”.',
      'The goods can clear, at the normal duty',
      ['Customs keeps the goods', 'The bill of lading is not valid', 'The invoice has to be made again'],
      { show },
    ),
    {
      id: 'ask',
      do: 'Ask the supplier for both.',
      hint: 'Under the open shipment, press “Write to the supplier” and read the message. If the Customs desk has proposed it, the message is already there. In real work you copy it into your mail and send it. Here, press “I have sent it”.',
      show,
      check: (c) => did(c, 'CUSTOMS_ASKED', (e) => (e.asked as { forShipment?: string } | undefined)?.forShipment === c.facts.shipmentId),
      done: 'Recorded with your name and the time, so nobody asks twice.',
    },
    {
      id: 'settle',
      do: 'The supplier answers that the packing list was wrong. Settle it: the booking is right.',
      hint: (f) => `Press ${f.ref} to open the shipment, then its Documents tab. Under “Differences”, on the row for ${f.packingName}, press “Booking is right”.`,
      show: { route: 'shipments', open: 'shipment', click: ['Documents'] },
      check: (c) => did(c, 'DOC_MISMATCH_DECIDED', (e) => e.docId === c.facts.packingId && e.field === 'pieces'),
      done: 'Nothing customs needs is open now. The certificate stays on the list as a way to pay less duty.',
    },
  ],
  wrap: 'Look at Customs papers each morning and start with the least time left. The OS never files with customs and never picks an [[HS code]]: you or the broker do.',
};
