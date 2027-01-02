// The Academy lesson on backhaul matching (#2306), in the Road operations track: reading a return-load
// suggestion on the Orders screen, and what it does not do.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'orders' };
export const BACKHAUL_LESSON: Lesson = {
  id: 'rd-backhaul',
  title: 'Return loads for arriving trucks',
  why: 'A truck that delivers and drives back empty burns fuel and driver hours for nothing. [[Backhaul]] matching pairs a truck arriving at a place with a waiting order leaving that place, so the return leg can earn. A match is a suggestion for a person, never a booking. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('orders'),
    question(
      'suggestion',
      '“Return loads for arriving trucks” suggests a carrier for a waiting order. What has happened so far?',
      'Read the panel’s first lines: it says a match is a suggestion for a person, never a booking or a [[tender]].',
      'Nothing is recorded, tendered, booked or contacted: the carrier still has to confirm the truck is free, fits the goods and is willing',
      ['The order is booked with that carrier', 'A tender has gone to the carrier', 'The client has been told the truck is coming'],
      { show },
    ),
    question(
      'empty-km',
      'A suggestion says “empty km avoided about 420 km”. How exact is that?',
      'The panel labels it an estimate from place distance: the empty drive back to where the arriving leg started, less the empty drive still needed from the order’s destination.',
      'It is an estimate from place distance, not a measured saving',
      ['It is the exact distance the truck will save', 'It is what the carrier has agreed to drive', 'It is added to the measured figures for the lane'],
      { show },
    ),
    question(
      'in-hand',
      'A suggestion shows “9 h in hand at departure”. What does that promise about delivery?',
      'The panel says it plainly: time in hand at departure is not a delivery promise. The road, loading and the carrier’s own plan still decide arrival.',
      'Nothing: it is the slack between departing and when the order is needed, not a delivery promise',
      ['Delivery 9 hours early', 'The client can be promised the earlier time', 'The truck may wait 9 hours before loading'],
      { show },
    ),
    question(
      'which-truck',
      'Which arriving trucks are suggested at all?',
      'Only the last road leg of a shipment, not yet done, arriving where a waiting open order starts, with the goods ready soon after arrival. Orders already pooled with others are left out, and each order and each leg gets at most one suggestion.',
      'A truck on its last road leg arriving where a waiting order starts, goods ready soon after',
      ['Any truck that has ever delivered to that place', 'Trucks still carrying goods for another client', 'The cheapest carrier on the lane, wherever its trucks are'],
      { show, done: 'Return-home matches, where the order goes back towards where the truck came from, are shown first.' },
    ),
  ],
  wrap: 'Treat every suggestion as a question to ask the carrier, not a plan: confirm the truck is free after delivery, fits the goods and is willing, then plan the order the usual way. In the sandbox the matches and figures are simulated.',
};
