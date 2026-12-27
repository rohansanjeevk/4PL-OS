// Checking every invoice as it arrives (#1403). The practice case is the overbilled invoice of `money-audit`, so the
// learner sees the same bill from the other side: not how to dispute it, but what is held back while it is open.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const AT = { route: 'audit', click: ['Before paying'], target: 'Before paying' };
export const BEFORE_PAYING_LESSON: Lesson = {
  id: 'money-before-paying',
  title: 'Check every invoice before it is paid',
  why: 'Money paid by mistake has to be asked for back, and some of it never comes. Checking each invoice as it arrives stops the mistake first. The [[Before paying]] tab puts every carrier invoice in one of three places. In your practice case a carrier has billed a delivered truck above its [[rate card]].',
  minutes: 4,
  situation: 'overbilled-invoice',
  steps: [
    openScreen('audit'),
    question(
      'where',
      (f) => `Where has invoice ${f.invoiceNo} ended up?`,
      (f) => `Open the “Before paying” tab and find ${f.invoiceNo}. The reason and the amount stand beside it.`,
      'In doubt',
      ['Agrees with the contract', 'Cannot be checked', 'Arrived, not checked yet'],
      { show: AT, done: (f) => `Right: the freight is billed at ${f.billedBase} and the contract gives ${f.expectedBase}.` },
    ),
    question(
      'held',
      'How much of an invoice in doubt is held back?',
      'Press the “?” beside “Held back”.',
      'The whole invoice, until a person settles it',
      ['Only the part above the contract', 'Nothing, it is paid and claimed later', 'Half of it'],
      { show: AT },
    ),
    question(
      'missing',
      'An invoice arrives with no container, waybill or LR number on it. What does the screen do?',
      '“Cannot be checked” lists what each invoice lacks. “Complete it” opens the form with what was read, for a person to fill in the rest.',
      'It says what is missing and waits for a person',
      ['It guesses the shipment from the amount', 'It approves it, as nothing is wrong', 'It deletes it'],
      { show: AT },
    ),
    question(
      'copy',
      'The same invoice arrives again by email. What happens to the money held back?',
      'Look for the line under the figures that says how many arrived and what is not counted.',
      'Nothing: a copy is listed and not counted',
      ['It doubles', 'The first one is removed', 'Both are approved'],
      { show: AT },
    ),
  ],
  wrap: 'Start the day with what is past due, then what is in doubt. In the sandbox, “Add a practice day” brings seven more invoices with every outcome among them. Approving still needs an admin, or the Finance desk inside its limit.',
};
