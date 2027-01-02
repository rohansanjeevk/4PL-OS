// The Academy lesson on returnable packaging (#2347), in the Road operations track: reading the
// collapsed panel below Stock by site, recording a movement, and what the balance does not do.
import type { Lesson } from '../academy';
import { openScreen } from './opsteps';
import { question } from './steps';

const show = { route: 'orders', target: 'Returnable packaging' };
export const PACKAGING_LESSON: Lesson = {
  id: 'rd-packaging',
  title: 'Returnable packaging: who holds what',
  why: 'Pallets, crates and totes go out with goods and are expected back, but without a balance nobody can say who is holding them or how long they have been out. The collapsed [[returnable packaging]] panel below Stock by site balances what a person records as sent out and returned, by holder and kind, oldest outstanding first. It is advice for a person: nothing is charged, invoiced or contacted. Practise in the [[sandbox]], where the figures are simulated.',
  minutes: 3,
  steps: [
    openScreen('open-orders', 'orders', 'Orders'),
    question(
      'advice',
      'A holder still has 40 pallets out, the oldest for six weeks. What has happened so far?',
      'Read the panel’s first lines: advice only, and nothing is charged, invoiced or contacted from there. Whether to chase the holder or charge for lost packaging is a person’s decision.',
      'Nothing yet: a person decides whether to chase or charge',
      ['The holder has been invoiced for the pallets', 'The holder has been told to return them this week', 'The pallets have been written off as lost'],
      { show },
    ),
    question(
      'recorded',
      'Where does the balance come from?',
      'From movements a person records in the panel — kind, went out or came back, how many, who holds it, and an optional shipment reference — checked before the movement is written. It is never inferred from pieces counted, package sizes or shipment weights.',
      'Recorded movements alone, never inferred from pieces counted',
      ['From the pieces counted at each hand-over', 'From package sizes on the product master', 'From shipment weights divided by a pallet weight'],
      { show },
    ),
    question(
      'oldest',
      'Returns are matched against the oldest packaging still out. Why?',
      'So the age stated is the age of the oldest lot not yet returned, and balances read oldest outstanding first — the holder who has kept packaging longest is seen first, not hidden behind recent movements.',
      'The age is the oldest lot not yet returned, oldest outstanding first',
      ['So recent returns clear the newest packaging first', 'So every holder’s age is the average of their lots', 'So a return can clear packaging sent out after it came back'],
      { show },
    ),
    question(
      'unmatched',
      'More came back from a holder than was recorded going out. How is that shown?',
      'Counted apart as unmatched returns, never netted into a negative balance that hides them; unreadable movements are counted apart too. And a holder with no movement recorded is not checked, not zero held — unknown is not cleared.',
      'Unmatched counted apart; no movement recorded means not checked, not zero held',
      ['As a negative balance against the next shipment', 'Ignored, because returns cannot exceed what went out', 'As proof the holder now holds nothing at all'],
      { show, done: 'Record each movement as it happens; the balance is only as good as the movements recorded.' },
    ),
  ],
  wrap: 'Record packaging out and back as it moves, read balances oldest outstanding first, and treat unmatched returns and holders with nothing recorded as unknown, not cleared. Chasing or charging stays a person’s decision. In the sandbox the movements and figures are simulated.',
};
