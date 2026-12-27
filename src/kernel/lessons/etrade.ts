// The Academy lesson on electronic trade documents (#1035), in the Ocean and air track, and its practice case: an
// ocean export at sea for the EU with a made-up bill, invoice and packing list, the packing list two packages short.
import type { Lesson, LessonStep, Situation, SituationInput } from '../academy';
import { SITUATIONS } from '../academy';
import type { KernelEvent } from '../types';
import { evtId, H } from '../ids';
import { CLIENT } from '../ref';
import { practicePapers } from '../etrade';
import { practiceShip } from './opscases';
import { did, openShipment } from './opsteps';
import { question } from './steps';

export function billOfLadingCase(s: SituationInput): Situation {
  const ship = practiceShip(s, { profile: 'EXP_OCEAN_EU', clientId: 'KES', anchor: { leg: 1, code: 'ARRIVED', at: s.now + 5 * 24 * H }, doneUpTo: s.now - 2 * H });
  const docs = practicePapers(ship);
  const at = s.now - 2 * H;
  const attached = docs.map((doc, i) => ({ id: evtId('sim', 'doc', ship.id, doc.sha256), aggregateId: ship.id, shipmentId: ship.id, occurredAt: at + i, recordedAt: at + i, source: 'sim', actor: 'sim', type: 'DOC_ATTACHED', doc }) as KernelEvent);
  return {
    events: [...ship.events, ...attached],
    facts: {
      clientId: 'KES',
      client: CLIENT.KES?.name ?? 'Kestrel Home Appliances',
      shipmentId: ship.id,
      ref: ship.ref,
      billId: `bl-${ship.id}`,
      packingId: docs[2].id,
      packingName: docs[2].name,
      consignee: docs[0].fields.consignee?.value ?? '',
      pieces: ship.plan.pieces,
      packed: Number(docs[2].fields.pieces?.value ?? 0),
    },
  };
}
SITUATIONS['bill-of-lading'] = billOfLadingCase;

const show: NonNullable<LessonStep['show']> = { route: 'shipments', open: 'shipment', click: ['Documents'] };
export const E_TRADE_LESSON: Lesson = {
  id: 'oa-bill',
  title: 'A bill of lading, from issue to surrender',
  why: 'The [[bill of lading]] decides who may collect a container. If it has not been [[surrendered|Surrender]] when the ship arrives, the box waits and [[demurrage]] starts. An [[electronic bill of lading]] can change hands in minutes, but only its [[holder|Bill holder]] can pass it on. Your practice export is five days from Rotterdam, with a made-up bill, invoice and packing list. What you record here is our own note of events, not a legal transfer.',
  minutes: 6,
  situation: 'bill-of-lading',
  steps: [
    openShipment(),
    question(
      'mismatch',
      'On the Documents tab, look at “Checks before issue”. What does the packing list disagree about?',
      'In the box “Bill of lading record”, each line that starts with “Differs” names the field, both values and where each was read.',
      'The number of packages',
      ['The port of discharge', 'The gross weight', 'The consignee'],
      { show: { ...show, target: 'sel:[data-testid="bill-checks"]' } },
    ),
    {
      id: 'settle',
      do: 'Settle it: the booking is right.',
      hint: (f) => `Under “Differences”, the row for ${f.packingName} says ${f.packed} packages against ${f.pieces} on the booking. Press “Booking is right”.`,
      show,
      check: (c) => did(c, 'DOC_MISMATCH_DECIDED', (e) => e.docId === c.facts.packingId && e.field === 'pieces'),
      done: 'Settled with your name. The bill can now be issued without open differences.',
    },
    {
      id: 'issue',
      do: 'Record the issue of an electronic bill, made out to order.',
      hint: 'In “Bill of lading record”, keep “Electronic bill of lading” and “Made out to order”. The first holder is the shipper. Press “Record the issue”.',
      show,
      check: (c) => did(c, 'BL_ISSUED', (e) => { const b = e.bill as { forShipment?: string; form?: string; toOrder?: boolean } | undefined; return b?.forShipment === c.facts.shipmentId && b.form === 'electronic' && !!b.toOrder; }),
      done: 'Issued. Fields nobody holds, such as the seal number, stay listed as missing.',
    },
    {
      id: 'transfer',
      do: (f) => `Transfer it to the buyer, ${f.consignee}.`,
      hint: (f) => `Type ${f.consignee} under “Received by” and press “Record a transfer”. Try another name under “Handed over by” first: only the holder can pass it on, so it is refused.`,
      show,
      check: (c) => did(c, 'BL_TRANSFERRED', (e) => e.billId === c.facts.billId),
      done: 'The buyer holds it now.',
    },
    {
      id: 'surrender',
      do: 'The buyer hands it to the carrier: record the surrender.',
      hint: 'The holder is filled in. Type the carrier’s name under “Received by” and press “Record the surrender”.',
      show,
      check: (c) => did(c, 'BL_SURRENDERED', (e) => e.billId === c.facts.billId),
      done: 'Surrendered. Audit → Bills at arrival now shows this container as clear.',
    },
    question(
      'efti',
      'Below it is a data set for the truck leg in the EU. What is the file you can save from it?',
      'Read the line under its heading. [[eFTI]] data counts with authorities only on a certified platform.',
      'A preparation file that lists what is missing',
      ['A certified eFTI record', 'A customs declaration', 'The legal title to the goods'],
      { show: { ...show, target: 'sel:[data-testid="efti-set"]' } },
    ),
  ],
  wrap: 'Check Audit → Bills at arrival before a ship comes in: chase the holder of every bill that is not surrendered, while the container still has [[free time]].',
};
