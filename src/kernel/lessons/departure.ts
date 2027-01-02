// The Academy lesson on the when-to-leave advisor (#2310), in the Road operations track: reading a
// leave-by time on the Orders screen, and what it does not do.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'orders' };
export const DEPARTURE_LESSON: Lesson = {
  id: 'rd-when-to-leave',
  title: 'When to leave: timing a departure',
  why: 'Leaving as soon as the goods are ready can mean hours sitting at a city edge through its [[no-entry hours]]. The when-to-leave panel tries departure times against the road-time estimate and shows the latest one that still arrives by the required date. It is advice for a person, never a dispatch. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('orders'),
    question(
      'advice',
      '“When to leave” shows a leave-by time for a waiting order. What has happened so far?',
      'Read the panel’s first lines: advice for a person, never a plan or a dispatch.',
      'Nothing is planned, dispatched, booked, tendered or contacted: the carrier still has to confirm a truck is free, fits the goods and is willing',
      ['The truck has been dispatched for that time', 'A tender has gone to the carrier', 'The client has been promised that arrival'],
      { show },
    ),
    question(
      'estimate',
      'A row says “Leave by 14:30 to arrive 09:00, 2 h in hand (estimate)”. How exact is that?',
      'Every time is an estimate: place-distance km driven at the road timing’s off-network speed, with rest stops, an optional night rest, and waiting at the destination’s city edge for its no-entry hours. The trip planner’s routed times may differ.',
      'It is an estimate with stated assumptions, not a measured or promised time',
      ['It is the exact time the truck will arrive', 'It is what the carrier has agreed to', 'The 2 h in hand can be promised to the client'],
      { show },
    ),
    question(
      'leave-later',
      'A row says leaving later “arrives at the same time”. Why would that be?',
      'Leaving at once, the truck would only wait at the destination’s city edge for the no-entry hours to end, or rest on the way — so a later departure loses nothing.',
      'Leaving earlier only waits at the city edge or rests: the arrival is the same',
      ['The road is faster later in the day, always', 'The required date moves when you leave later', 'The order is given priority if it leaves late'],
      { show },
    ),
    question(
      'no-on-time',
      'A row says “No departure arrives by the required date”. What is the panel telling you?',
      'Even leaving at once arrives late, by the amount shown. That is a fact to act on with the client and the carrier, not something the panel fixes: it books and contacts nobody.',
      'Even leaving at once is late: a person must decide what to do, the panel changes nothing',
      ['The order has been cancelled', 'A faster carrier has been booked', 'The required date has been moved for you'],
      { show, done: 'The six with the least time in hand are shown first, of the 50 soonest-required waiting orders advised.' },
    ),
  ],
  wrap: 'Treat every leave-by time as a question to ask the carrier, not a plan: confirm a truck is free, fits the goods and is willing, then plan the order the usual way. In the sandbox the orders and figures are simulated.',
};
