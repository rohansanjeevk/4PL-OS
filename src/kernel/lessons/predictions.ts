// The Academy lesson on the prediction scorecard (#1404), in the Analytics and planning track: how to read what the app
// said against what happened, and what a count without a rate means.
import type { Lesson } from '../academy';
import { openScreen, question } from './steps';

const show = { route: 'analytics', click: ['Prediction quality'], target: 'What it said, and what happened' };
export const PREDICTIONS_LESSON: Lesson = {
  id: 'an-prediction-scorecard',
  title: 'Check whether the predictions were right',
  why: 'Before you lean on a prediction, or let an agent act alone, look at how it did on your own shipments. The [[prediction scorecard]] sets what the app said against what happened, and says so when it does not know.',
  minutes: 4,
  steps: [
    openScreen('analytics'),
    question(
      'few',
      'Open “Prediction quality”. A line shows “5 of 6” with “too few for a rate”. What does that tell you?',
      'Fewer than eight known outcomes give no percentage: the next one or two could change it completely.',
      'Not enough has happened yet to say how good it is',
      ['It is right 83% of the time', 'It is wrong once a week', 'The agent should act alone'],
      { show },
    ),
    question(
      'unknown',
      'A shipment is a week past its planned date and nobody has reported a delivery. How does its prediction count?',
      'Look at “Outcome not known”. An outcome nobody recorded is no evidence either way.',
      'As not known: neither right nor wrong',
      ['As right, since nobody complained', 'As wrong, since it must be late', 'It is left off the screen'],
      { show, done: 'If many are not known, get the deliveries reported first: the missing ones are often the late ones.' },
    ),
    question(
      'range',
      'An arrival range claims to hold 80% of the time. It held 58%, with a likely range of 45 to 70%. What do you do?',
      'The mark on the line is what the range claims. Here the whole likely range sits below it.',
      'Allow more time than the range says',
      ['Trust it: 58 is close to 80', 'Wait, since the range is always right in the end', 'Ask for a narrower range'],
      { show },
    ),
    question(
      'refused',
      'Open “Ops room moves”. Three were refused, and two of those shipments were late without the move. Would the move have saved them?',
      'The log holds what happened without the move. What would have happened with it was never seen.',
      'Nobody can know, but it is a reason to look at why they were refused',
      ['Yes, both of them', 'No, since a person refused it', 'Yes, by the chance the plan gave'],
      { show },
    ),
  ],
  wrap: 'Read the count before the rate, and the range before the figure. In the sandbox every outcome is simulated: it shows how the screen works, not how well the app predicts your freight.',
};
