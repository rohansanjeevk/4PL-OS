// The Academy lesson on recall trace (#2339), in the Control tower track: searching one
// recorded SKU lot under Stock at risk, and what the trace does not do.
import type { Lesson } from '../academy';
import { openScreen } from './opsteps';
import { question } from './steps';

const show = { route: 'tower', target: 'Stock at risk' };
export const RECALL_TRACE_LESSON: Lesson = {
  id: 'ct-recall-trace',
  title: 'Recall trace: where one recorded lot went',
  why: 'When a lot is in question, the first need is to see where it went before anyone decides anything. The [[recall trace]] under Stock at risk on the Tower searches one recorded SKU and lot and shows the confirmed lines beside same-SKU lines whose lot was not recorded, which cannot be ruled out. It is a read-only trace for a person: nothing is held, recalled or contacted. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('open-tower', 'tower', 'Tower'),
    question(
      'readonly',
      'You trace a lot and find confirmed lines waiting, in transit and delivered. What has happened so far?',
      'Read the panel’s first lines: a read-only trace for a person, and nothing is held, recalled or contacted from there. What to hold, return or tell a client is a person’s decision.',
      'Nothing yet: a person decides what to hold, return or tell a client',
      ['The confirmed stock has been put on hold', 'The clients on the confirmed lines have been told', 'A recall has been recorded for the lot'],
      { show },
    ),
    question(
      'confirmed',
      'Which lines count as confirmed for the lot you searched?',
      'Only lines recorded with exactly that SKU and that lot. A lot is never guessed from dates, the SKU, a supplier or neighbouring lines, and a shipment counted through its orders is never counted twice.',
      'Lines recorded with exactly that SKU and lot; a lot is never guessed',
      ['Lines for the same SKU shipped in the same week', 'Lines from the same supplier, whatever lot they carry', 'Lines whose lot can be worked out from their dates'],
      { show },
    ),
    question(
      'cannot-rule-out',
      'A same-SKU line is listed as “cannot rule out”. What does that mean?',
      'Its lot was not recorded, or cannot be read as a lot id, so it cannot be shown to be a different lot: unknown is not cleared, and it stays on the list with the same prominence as the confirmed lines. Lines recorded with another lot are counted apart.',
      'Its lot is unknown, so it is not cleared and stays beside the confirmed lines',
      ['It is probably fine and can be ignored', 'It has been shown to carry a different lot', 'Its lot was guessed from its dates'],
      { show },
    ),
    question(
      'export',
      'You download the trace. Who is that file for?',
      'The export is internal only, labelled internal — and simulated in the sandbox — and never a client document. The summary also names other-lot lines and lines whose quantity cannot be read apart, rather than folding them into the totals.',
      'Internal only, never a client document',
      ['The clients on the confirmed lines', 'The carrier, so it can hold the freight', 'Anyone who asks; it is a client report'],
      { show, done: 'Confirmed quantities are split by waiting, in transit, delivered and cancelled, with clients and destinations counted apart.' },
    ),
  ],
  wrap: 'Trace first, then decide: work from the confirmed lines, keep the cannot-rule-out lines in view until their lot is known, and treat the export as internal only. A lot that was never recorded cannot be guessed back. In the sandbox the orders, shipments and figures are simulated.',
};
