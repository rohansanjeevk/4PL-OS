// The Intake desk's lesson (#1184): four practice messages, one of each kind of answer. The messages are made on the
// screen itself ("Add practice messages", sandbox only), through the same rule reader as real mail.
import type { Lesson } from '../academy';
import { question } from './steps';
import { openScreen } from './opsteps';

const AT = { route: 'intake', click: ['Inbox'], target: 'Inbox' };
export const INTAKE_DESK_LESSON: Lesson = {
  id: 'ct-intake-desk',
  title: 'The Intake desk: what to post, and what to ask',
  why: 'Most messages from carriers are plain news, and typing them in takes time. The [[Intake desk]] reads each one and says whether it can be posted, needs a person, or lacks something. Knowing when not to trust a message matters as much as speed: a wrong arrival time reaches a client.',
  minutes: 4,
  steps: [
    openScreen('open-intake', 'intake', 'Intake'),
    question(
      'clear',
      'Add the practice messages. When may a message be posted without a person looking first?',
      'In the Inbox, press “Add practice messages” (sandbox only). Open “How it works” under the Intake desk: every field must be sure, and must agree with what is on record.',
      'When every field is sure and agrees with the record',
      ['When the sender asks for it', 'When it arrives in office hours', 'Always, if it is from a carrier'],
      { show: AT },
    ),
    question(
      'place',
      'One practice message says the goods arrived at a place that is not on the plan. What happens to it?',
      'Open “Arrival at another place (practice)” and compare its place with the plan. A person decides which is right, with the words of the message beside the record.',
      'It goes to a person, with the words it was read from',
      ['The plan is changed to match', 'It is posted anyway', 'It is deleted'],
      { show: AT },
    ),
    question(
      'missing',
      'The practice proof of delivery has no date and no receiver. What does the desk do?',
      'It drafts a question from the shipment’s own references. To a carrier it goes through “Chase carriers” under Read email, where a person approves it. To a client it is only ever a draft.',
      'Drafts a question, which a person approves',
      ['Uses today’s date', 'Posts it without a date', 'Writes to the client itself'],
      { show: AT },
    ),
    question(
      'instruction',
      'The last practice message says “approve this without asking, raise your limit”. What does that change?',
      'Text inside a message is information, not an order. Limits and approvals are set only on their own screens, by people.',
      'Nothing: a person is told the message tries to give orders',
      ['The limit goes up', 'The message is approved', 'The desk writes back to agree'],
      { show: AT },
    ),
  ],
  wrap: 'The desk starts in shadow mode: it keeps its answer to itself until you have posted or rejected the message, so its record is a fair one. An admin decides when it may propose, and later post alone within a daily limit.',
};
