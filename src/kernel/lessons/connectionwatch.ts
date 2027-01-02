// The Academy lesson on connection watch (#2343), in the Control tower track: reading the
// hand-overs between legs on the Shipments screen, and what the watch does not do.
import type { Lesson } from '../academy';
import { openScreen } from './opsteps';
import { question } from './steps';

const show = { route: 'shipments', target: 'Connection watch' };
export const CONNECTION_WATCH_LESSON: Lesson = {
  id: 'ct-connection-watch',
  title: 'Connection watch: hand-overs that will be missed',
  why: 'A shipment with two legs can miss its connection quietly: the inbound leg slips, and nobody sees the hand-over shrink until the outbound leg has left without the goods. The [[connection watch]] above the Shipments list shows every hand-over still to come, tightest first, with the hours between the inbound arrival and the outbound departure. It is advice for a person: nothing is rebooked or contacted. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('open-shipments', 'shipments', 'Shipments'),
    question(
      'advice',
      'A hand-over reads “missed as planned”. What has happened so far?',
      'Read the panel’s first lines: advice only, and nothing is rebooked, tendered, booked or contacted from there. Whether to rebook the next leg or expedite the inbound one is a person’s decision.',
      'Nothing yet: a person decides whether to rebook or expedite',
      ['The next leg has been rebooked onto a later departure', 'The carrier has been told to hold the outbound leg', 'The client has been warned the connection will be missed'],
      { show },
    ),
    question(
      'times',
      'Each arrival and departure carries a label: actual, estimate or plan. Which time is used?',
      'The same times the shipment screen shows: the actual where it has happened, else the latest estimate, else the plan, and the basis is named on every row so an estimate is never read as a fact. Planned slack stands beside current slack, so how much of the hand-over a delay has eaten is plain.',
      'Actual, then latest estimate, then plan, each labelled; planned slack beside current slack',
      ['Always the planned times, whatever has happened since', 'The earliest time anyone recorded for each leg', 'A fresh estimate worked out by the watch itself'],
      { show },
    ),
    question(
      'tight',
      'A hand-over with 8 hours of slack is called tight. Where does that line come from?',
      'Under 12 hours is called tight, and the screen says plainly that the 12-hour line is an assumption, not a carrier’s minimum connect time, which is not in the log. Slack itself is a subtraction of the recorded times, not a promise.',
      'The 12-hour tight line is a stated assumption, not a carrier minimum',
      ['It is the carrier’s minimum connect time from the booking', 'It is worked out from past hand-overs on the lane', 'It is the time customs usually needs at that place'],
      { show },
    ),
    question(
      'not-judged',
      'Some hand-overs are counted apart and never judged. Which ones?',
      'Hand-overs where the two legs meet at different places, because the transfer between them is not recorded and its time is unknown, not zero; and hand-overs with a time that cannot be read. A leg that has already left is history, not a watch.',
      'Different-place and unreadable hand-overs, counted apart and never judged',
      ['Hand-overs with more than a day of slack', 'Hand-overs between two road legs', 'Hand-overs whose client has not been told yet'],
      { show, done: 'Negative slack is missed as planned: as the times now stand, the goods arrive after the next leg leaves.' },
    ),
  ],
  wrap: 'Watch the tightest hand-overs first, read each time by its label, and treat the 12-hour tight line as an assumption to check against what the carrier really needs. Different-place hand-overs stay unjudged until the transfer is recorded. In the sandbox the shipments and figures are simulated.',
};
