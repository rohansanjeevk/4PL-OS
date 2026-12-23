// The lesson on "Connect your data" (#1204): a practice tracker from file to map, with a question on each thing the OS
// asks instead of guessing. The practice file is made on the screen itself, in the sandbox only.
import type { Lesson } from '../academy';
import { did, question } from './steps';
import { openScreen } from './opsteps';

const AT = { route: 'intake', click: ['Connect your data'], target: 'Connect your data' };
export const CONNECT_DATA_LESSON: Lesson = {
  id: 'ad-connect-data',
  title: 'Connect your data: from a spreadsheet to the map',
  why: 'A new client already keeps a list of its shipments somewhere, with its own headers, dates and units. “Connect your data” reads that list as it is, asks about what the file does not say, and puts the freight on the map. Each place data comes from is a [[data source]], and the next file from it starts from what you confirmed.',
  minutes: 5,
  steps: [
    openScreen('open-intake', 'intake', 'Intake'),
    question(
      'unit',
      'Open the practice file “a 4PL’s tracker”. Why does the OS ask what unit the weight is in?',
      'On “Connect your data”, press “Practice file: a 4PL’s tracker”. Some rows say kg or MT, and some only give a number: read the line under the question.',
      'Some rows give a number with no unit',
      ['The file is damaged', 'Every weight must be typed again', 'It asks for every file'],
      { show: AT },
    ),
    {
      id: 'bring-in',
      do: 'Answer the question, read what is refused, and bring the shipments in.',
      hint: 'Choose “Kilograms”. Under “Check before it is saved”, two rows are refused with their reasons. Settle any name it asks about, then press “Bring in … shipments” at the bottom.',
      show: AT,
      check: (c) => did(c, 'DATA_IMPORTED', (e) => e.holds === 'shipments' && Number(e.taken) > 0),
      done: 'They are in. “See them on the map” shows where each one is.',
    },
    question(
      'dates',
      'In another file every date looks like 03/04/2026. What does the OS do?',
      'A date above the 12th, such as 13/04, settles a column by itself. With none, nothing in the file can.',
      'It asks whether that is 3 April or 4 March',
      ['It takes the day first', 'It takes the month first', 'It leaves the dates empty'],
    ),
    question(
      'again',
      'You drop the same file again next week, with two new departure times. What happens?',
      'Each shipment is recognised by its own number, its bill or its container.',
      'The two times are added; nothing is created twice',
      ['Every shipment is created again', 'The file is refused', 'The old shipments are deleted'],
    ),
  ],
  wrap: 'A wrong file can be found under “Files brought in” and its shipments taken back out, as long as nobody has worked on them. Connections that need a password or key are made on the server of the standalone site, never in this page.',
};
