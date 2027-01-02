// The Academy lesson on client credit exposure (#2332), in the Money track: reading the
// panel on Client billing, and what it does not do.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'audit', click: ['Client billing'] };
export const CREDIT_EXPOSURE_LESSON: Lesson = {
  id: 'money-credit-exposure',
  title: 'Client credit exposure: what a client owes against their limit',
  why: 'A client can owe more than anyone meant to allow, spread across approved invoices, drafts and delivered work not yet billed. The [[credit exposure]] panel on Client billing sets that total, each part named, against a limit an admin set in the client’s contract terms. It is internal advice for a person, never a hold or a block. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('audit'),
    question(
      'advice',
      '“Client credit exposure” shows a client over their limit. What has happened so far?',
      'Read the panel’s first lines: internal advice only, and nothing is held, blocked, billed or contacted from there. Whether to take more work from that client is a person’s decision.',
      'Nothing yet: a person decides whether to take more work, chase payment or change the limit',
      ['New work for the client has been blocked', 'The client has been told they are over their limit', 'Their draft invoices have been approved to bill them sooner'],
      { show },
    ),
    question(
      'limit',
      'Where does the limit come from, and who may set it?',
      'Only a limit an admin set on the contract form counts. It is never read from a contract by the reader and never derived from payment days or past invoices, and a blank field means no limit is on record.',
      'An admin set it on the contract form; it is never guessed or read from the contract',
      ['The contract reader takes it from the signed contract', 'It is worked out from the client’s payment days', 'Every client starts on the same default limit'],
      { show },
    ),
    question(
      'parts',
      'What is added into a client’s exposure total?',
      'Three named parts: what is owed on approved invoices, with the overdue part named apart; draft invoices; and delivered, priced work not yet billed. Each part is shown apart, never merged into one unexplained number.',
      'Owed on approved invoices, draft invoices and delivered work not yet billed, each named',
      ['Only invoices that are already overdue', 'Everything the client has ever been billed', 'The value of orders still waiting to move'],
      { show },
    ),
    question(
      'unchecked',
      'A client is listed as “not checked”. What does that mean, and who can see the limit?',
      'No limit is on record for them, so they have not been shown to be within any limit: not checked is unknown, not a pass. Limits, exposure and headroom are internal only and never reach the client, the portal or any client export.',
      'No limit is on record, so nothing is shown either way; the limit itself never reaches the client',
      ['They are within their limit; the client sees the headroom in the portal', 'Their limit is zero, so all their work is blocked', 'They owe nothing, so there is nothing to check'],
      { show, done: 'Near means four fifths or more of the limit is used; over means the total passes it, and headroom goes negative.' },
    ),
  ],
  wrap: 'Treat every over or near line as a question to settle before more work is taken on: chase what is owed, bill what is delivered, or have an admin set or change the limit on the contract form. A client with no limit on record is not checked, never within a limit nobody set. In the sandbox the clients and figures are simulated.',
};
