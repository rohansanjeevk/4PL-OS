// How you decide (#1413): the learner opens the page's made-up example, so nothing is written and no practice case is needed.
import type { Lesson } from '../academy';
import { question } from './steps';
import { openScreen } from './opsteps';

const AT = { route: 'mywork', click: ['How you decide'], target: 'How you decide' };
export const HABITS_LESSON: Lesson = {
  id: 'ct-how-you-decide',
  title: 'What your own decisions show',
  why: 'If you make the same choice nearly every time, it saves a moment to see it first. The app reads a [[Pattern]] from decisions already on record, shows you the cases, and lets you switch it off. It also tells you when a habit has turned out worse.',
  minutes: 3,
  steps: [
    openScreen('open-mywork', 'mywork', 'My work'),
    question(
      'does',
      'What does a pattern change on a plan or an invoice?',
      'Press “How you decide”, then “See an example” (sandbox only). Read “How it works” at the top.',
      'The order of the choices, with the reason beside it',
      ['It approves the usual choice', 'It hides the other choices', 'It raises your limit'],
      { show: AT },
    ),
    question(
      'worse',
      'In the example, one habit left goods arriving late more often. What does the app do with it?',
      'Look for the amber line in the example. It says how often each choice went well.',
      'It says so, and does not offer it first',
      ['It offers it first anyway', 'It deletes the pattern', 'It tells your manager'],
      { show: AT },
    ),
    question(
      'who',
      'Who sees your patterns on this page?',
      'Read the line under the introduction, and the part about the team.',
      'Only you; a lead sees team patterns with at least five people behind them',
      ['Your lead sees each person’s', 'Everyone in the team', 'Your clients'],
      { show: AT },
    ),
  ],
  wrap: 'A pattern needs at least 8 decisions on 3 different days, so it appears slowly. After five of the same in a row the app may ask once whether to offer that choice first. A yes is your setting; a no is remembered.',
};
