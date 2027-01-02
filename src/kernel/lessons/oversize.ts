// The Academy lesson on oversize readiness (#2321), in the Road operations track: reading a
// flag on the Orders screen, and what it does not do.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'orders' };
export const OVERSIZE_LESSON: Lesson = {
  id: 'rd-oversize',
  title: 'Oversize readiness: pieces that will not fit a standard truck',
  why: 'A single package too long, wide, tall or heavy for the standard truck can be tendered as an ordinary load and only fail at loading. The [[oversize]] panel flags waiting orders whose planned mode is road and whose largest known package breaks that truck’s envelope. It is a suggestion for a person, never a booking. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('orders'),
    question(
      'suggestion',
      '“Oversize readiness” flags an order. What has happened so far?',
      'Read the panel’s first lines: a flag grants no permit and approves no route, and nothing is recorded, tendered, booked or contacted.',
      'Nothing yet: the carrier and the authorities still have to confirm vehicle, route, permits and escort',
      ['A permit has been granted for the load', 'A special vehicle has been booked', 'The route has been approved for the piece'],
      { show },
    ),
    question(
      'known',
      'Which package sizes can flag an order?',
      'Only a known size — the product master’s own size, or the sandbox’s sample sizes. A size guessed from the type of goods is listed as not checked and never guessed into a flag, and piece weight is checked only where a gross weight per package is on file, never derived from the order’s weight.',
      'Known sizes only; a guessed size is not checked, so no flag does not show the order fits',
      ['Any size, including a guess from the type of goods', 'The order’s total weight shared across its packages', 'The standard pallet taken when nothing is on file'],
      { show },
    ),
    question(
      'qualify',
      'Which orders are checked, and against what?',
      'Waiting orders whose planned mode is road, against the standard truck the load builder would book. An ocean or air lane, or no lane at all, is not checked against a truck, and a piece may turn on the floor — length and width swapping — before it is called too long or too wide.',
      'Planned road orders, against the standard truck, with the piece allowed to turn on the floor',
      ['Every waiting order, whatever its planned mode', 'Road orders, with the piece fixed in its listed orientation', 'Only orders already tendered to a carrier'],
      { show },
    ),
    question(
      'unchecked',
      'Most waiting road orders are listed as not checked. What does the panel do, and what does “not checked” mean?',
      'That list starts collapsed so it does not crowd the Orders screen, with its count still in the header. Not checked means a package size is a guess: the order has not been shown to fit, and the size needs putting on file before anyone relies on it.',
      'The list starts collapsed; not checked is unknown, not a pass',
      ['The list is deleted; not checked orders are treated as fitting', 'The panel hides the count; not checked means too big', 'Nothing changes; not checked means the piece was measured'],
      { show, done: 'Select order ticks a flagged order in the list so it can be planned the usual way, with a special vehicle where one is needed.' },
    ),
  ],
  wrap: 'Treat every oversize flag as a question to settle before tendering: confirm the vehicle, route, permits and escort with the carrier and the authorities, and put guessed package sizes on file so unchecked orders can be checked. In the sandbox the orders and figures are simulated.',
};
