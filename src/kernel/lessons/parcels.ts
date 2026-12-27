// The Academy lesson on parcel carriers (#730), in the Road operations track: the whole sandbox flow of Orders → Parcels
// (#698), from the sample rate sheet to the wrong-zone finding. It needs no practice case: the learner makes the parcel.
import type { Lesson, LessonCtx } from '../academy';
import { did, openScreen } from './opsteps';
import { done, question } from './steps';

/** The parcels the learner booked on a sample service since the lesson began. */
const mine = (c: LessonCtx) => done(c, 'PARCEL_BOOKED', (e) => !!(e.parcel as { sample?: boolean }).sample).map((e) => e.parcel as { id: string; carrier: string });

export const PARCELS_LESSON: Lesson = {
  id: 'rd-parcels',
  title: 'Send a parcel and check its bill',
  why: 'A small box goes by courier, not by truck. Each courier has its own zones, weight steps and extra charges, so the cheapest one changes from box to box, and a parcel billed in the wrong zone is easy to miss among hundreds of lines. Here you send one practice parcel from price to bill. The couriers, prices and invoice are made up. Publishing a rate sheet needs admin access.',
  minutes: 7,
  steps: [
    openScreen('open-orders', 'orders', 'Orders'),
    {
      id: 'publish',
      do: 'Publish the sample rate sheet.',
      hint: 'Open the “Parcels” tab, then “Parcel services”. Press “Try the sample sheet”, look at what was read, and press “Publish 3 services”. If they are there already, publishing again makes the next version.',
      show: { route: 'orders', click: ['Parcels', 'Parcel services'], target: 'Import a rate sheet' },
      check: (c) => did(c, 'PARCEL_SERVICE_PUBLISHED', (e) => !!(e.service as { sample?: boolean }).sample),
      done: 'Published. A parcel keeps the version of the sheet it was booked on, so its bill is checked against the right prices.',
    },
    {
      id: 'book',
      do: 'Compare the services for a small box, choose one and say why.',
      hint: 'Open “Rate shop”. Leave the box as it is: one piece of 1.2 kg going to 560034, Bengaluru. Pick a service in the list, type your reason under it and press “Book with” and its name.',
      show: { route: 'orders', click: ['Parcels', 'Rate shop'], target: 'Reason for the choice' },
      check: (c) => mine(c).length > 0,
      done: 'Booked here, with your reason. In real work you book it in the carrier’s own system too. The box weighs 1.2 kg but is charged as more, because couriers charge for size when a box is big for its weight.',
    },
    question(
      'print',
      'Print the label and the day’s manifest. What do both say about the tracking number?',
      'Under “Labels and manifests”, press “Print labels” on your parcel’s row, then “Print manifest for” and the carrier’s name. Your browser’s print window opens each time: cancel it if you have no printer. The sheet stays on the screen to read.',
      'It has not been entered yet',
      ['The OS has made one up', 'It is the same as our reference', 'The carrier does not use one'],
      { show: { route: 'orders', click: ['Parcels', 'Labels and manifests'] }, done: 'Right. Only the carrier can give a tracking number, so the space stays empty until someone enters it.' },
    ),
    {
      id: 'track',
      do: 'Enter a tracking number for your parcel.',
      hint: 'On your parcel’s row, type a practice number such as SAMPLE-123456 where it says “From the carrier”, and press “Save” beside it. In real work, enter only the number the carrier gave you.',
      show: { route: 'orders', click: ['Parcels', 'Labels and manifests'], target: 'Tracking number' },
      check: (c) => did(c, 'PARCEL_TRACKING_SET', (e) => mine(c).some((p) => p.id === e.parcelId)),
      done: 'Saved. A label printed from now on carries the number.',
    },
    {
      id: 'invoice',
      do: 'The courier’s bill arrives (simulated). Import it.',
      hint: 'Open “Invoice audit”. Press “Try a sample invoice from” the carrier you booked with, then “Save 1 invoice”. Read the line in red below.',
      show: { route: 'orders', click: ['Parcels', 'Invoice audit'], target: 'Import a parcel invoice' },
      check: (c) => did(c, 'PARCEL_INVOICE_IMPORTED', (e) => { const i = e.invoice as { sample?: boolean; carrier?: string }; return !!i.sample && mine(c).some((p) => p.carrier === i.carrier); }),
      done: 'Each line was checked against the rate sheet. One is billed in a dearer zone than the parcel’s own.',
    },
    question(
      'finding',
      'The same line is now a [[recovery finding]]. Open it. How does it know the zone is wrong?',
      'Go to Audit, open “Recoveries”, then “Findings”, and press “Parcel zone errors”. Read the evidence on the finding.',
      'Its two pincodes are in another zone',
      ['The carrier wrote to say so', 'The client complained', 'Most parcels are in that zone'],
      { show: { route: 'audit', click: ['Recoveries', 'Findings', 'Parcel zone errors'], target: 'sel:[data-testid="finding-detail"]' } },
    ),
  ],
  wrap: 'Compare before you book, keep the reason, and check every bill against the sheet. From the finding, “Open recovery case” starts asking for the money back; a person raises it with the carrier.',
};
