// The Academy lesson on street-turn matching (#2314), in the Ocean and air track: reading a
// suggested container reuse on the Orders screen, and what it does not do.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'orders' };
export const STREET_TURN_LESSON: Lesson = {
  id: 'oa-street-turn',
  title: 'Street turns: reusing an arriving container',
  why: 'An import container is unloaded, sent back empty to a depot, and another empty is released for an export nearby. A [[street turn]] reuses the same box where it was unloaded. The panel pairs arriving containers with waiting export orders at the same place. It is a suggestion for a person, never a booking. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('orders'),
    question(
      'suggestion',
      '“Street turns for arriving containers” pairs a box with a waiting export order. What has happened so far?',
      'Read the panel’s first lines: a real street turn happens where the import is unloaded, and the shipping line must approve reusing its container.',
      'Nothing is recorded, booked, tendered or contacted: the line must approve, and whether the box is empty, clean, undamaged and cleared is not in the log',
      ['The container has been booked for the export', 'The line has approved the reuse', 'The export order has been planned onto that box'],
      { show },
    ),
    question(
      'where',
      'Where does a real street turn happen?',
      'The import is unloaded, the box is checked and cleared, and the export goods are loaded into it there — instead of the empty going back to a depot and another empty being released.',
      'Where the import is unloaded, with the line’s approval',
      ['At the depot, after the empty is returned', 'At the load port, before the import sails', 'Wherever the export client asks'],
      { show },
    ),
    question(
      'qualify',
      'Which arriving containers and orders are paired?',
      'The last leg is ocean, arriving within a week (or arrived within two days), the box type is on the leg, and a waiting export order starts at that place, fits in one box of that type, its goods ready within three days of arrival, with time still in hand. Pooled orders are left out.',
      'An arriving ocean box and a waiting export at the same place that fits it, goods ready soon after arrival',
      ['Any empty container anywhere in the country', 'A road truck arriving at the export’s origin', 'Orders already pooled with other clients'],
      { show },
    ),
    question(
      'moves',
      'A row says “2 empty moves avoided”. What kind of figure is that?',
      'It is counted, not measured: the depot return and the empty release a reuse would not need. The wait and the time in hand against the required date are shown beside it, and the time in hand is not a promise.',
      'A count of the two empty moves a reuse skips, not a measured saving',
      ['A measured saving already banked', 'Money the line has agreed to refund', 'Two bookings that have been cancelled'],
      { show, done: 'The six with the shortest wait for the goods are shown first, one suggestion per shipment and per order.' },
    ),
  ],
  wrap: 'Treat every street-turn suggestion as a question to ask the shipping line, not a booking: get its approval, confirm the box is empty, clean, undamaged and cleared, then plan the export the usual way. In the sandbox the orders and figures are simulated.',
};
