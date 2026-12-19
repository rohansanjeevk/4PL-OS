// The Academy's analytics and planning track (#543, part B): figures and their ranges, network design, carbon and
// the warehouse twin.
import type { Track } from '../academy';
import { did, openScreen, question } from './steps';

export const ANALYTICS_PLANNING: Track = {
  id: 'analytics-planning',
  title: 'Analytics and planning',
  blurb: 'Reading the numbers honestly and planning ahead: every rate comes with its [[likely range]], and the planning tools show what a change would do before anyone makes it.',
  badge: 'Clear thinker',
  lessons: [
    {
      id: 'an-ranges',
      title: 'Read a figure and its range',
      why: 'A figure such as “82% on time” sounds exact, but it comes from a limited number of shipments. With 10 shipments it could easily be 70% or 95% next month by chance. So every rate in the OS is shown with its [[likely range]]: where the true figure probably is. Reading the range stops you celebrating or panicking over noise.',
      minutes: 3,
      steps: [
        openScreen('analytics', 'The dashboard shows each figure with its range.'),
        question(
          'means',
          'The dashboard says “On time 82%, likely range 74 to 88%”. What does the range mean?',
          'The range is where the true figure most probably lies, given how many shipments it is based on. More shipments give a narrower range.',
          'The true figure is probably somewhere in it; with fewer shipments it is wider',
          ['Some shipments were 74% on time and others 88%', 'The target is between 74 and 88%', 'The figure is wrong by 6%'],
          { show: { route: 'analytics', click: ['Dashboard'] } },
        ),
        question(
          'change',
          'Last month 80% on time, this month 84%, and the two ranges overlap a lot. Has it really improved?',
          'When the ranges overlap a lot, the change could be chance. The OS calls a change real only when it is clear of chance; the “What changed” tab says which ones are.',
          'Not shown yet: the change could be chance',
          ['Yes, by 4 points', 'No, it got worse', 'Only if the target is 84%'],
          { show: { route: 'analytics', click: ['What changed'] } },
        ),
        question(
          'small',
          'Why does a small client’s figure have a much wider range than the whole team’s?',
          'The range depends on how many shipments are behind the figure. A small client has few.',
          'Few shipments are behind it',
          ['Small clients are less reliable', 'Their carriers report less often', 'It is a mistake'],
        ),
      ],
      wrap: 'Say the figure with its range, and call a change real only when the OS does. Each figure’s definition is one click away under its name.',
    },
    {
      id: 'an-network',
      title: 'Network design',
      why: 'Where the team keeps its gateways and warehouses decides most of what freight costs and how fast it arrives. [[Network design]] tries many layouts on the flows you really shipped and shows the cheapest that keeps to your service and carbon limits. It changes nothing by itself: a person compares and decides.',
      minutes: 4,
      steps: [
        openScreen('twin'),
        question(
          'looks',
          'What does network design look for?',
          'Open the “Network design” tab in Twin. The first line says what it does; the verdict under the limits says what it found.',
          'The cheapest layout of gateways and warehouses within the service and carbon limits',
          ['The fastest truck on each lane', 'The carrier with the best score', 'Where clients should build factories'],
          { show: { route: 'twin', click: ['Network design'] } },
        ),
        question(
          'tighter',
          'You raise the service limit from 85% to 95% on time. What can happen to the cost of the cheapest layout?',
          'A tighter limit rules out some layouts, so the cheapest one left can only cost the same or more. The table “What each limit costs” shows by how much.',
          'It stays the same or goes up',
          ['It goes down', 'It always stays the same', 'The limit has no effect on cost'],
          { show: { route: 'twin', click: ['Network design'] } },
        ),
        question(
          'who',
          'The run finds a layout ₹40 lakh a year cheaper. Who changes the live network?',
          'Costs here are estimates from sample rates and fixed costs. The page says it: nothing here changes the live network.',
          'A person, after comparing the options',
          ['The OS, straight away', 'The carriers', 'Nobody: the run already did'],
        ),
      ],
      wrap: 'Use it to ask good questions: what each limit costs, which flows move, and how sure the estimate is.',
    },
    {
      id: 'an-carbon',
      title: 'Carbon',
      why: 'Clients increasingly ask how much greenhouse gas their freight releases, and many have targets to cut it. The OS estimates the [[CO2e]] of every journey from its weight, distance and type of transport, in [[tonne-km]], and shows each figure with its range, because it is an estimate, not a measurement.',
      minutes: 3,
      steps: [
        openScreen('analytics'),
        question(
          'what',
          'The emissions figures in the OS are…',
          'Open the “Emissions” tab in Analytics. The note under each figure says how it is made.',
          'Estimates from weight, distance and type of transport, with a range',
          ['Measured by sensors on every truck', 'Reported by each carrier', 'Exact figures from the client'],
          { show: { route: 'analytics', click: ['Emissions'] } },
        ),
        question(
          'tkm',
          'What is a tonne-km?',
          'It is the unit freight is measured in for emissions: weight times distance.',
          'One tonne of goods moved one kilometre',
          ['A tonne of CO2e', 'A kilometre driven by an empty truck', 'A tax on heavy trucks'],
        ),
        question(
          'mode',
          'For the same goods over the same distance, which usually releases the most CO2e?',
          'Per tonne-km, air is many times road, and road is several times sea.',
          'Air',
          ['Sea', 'Road', 'They are all about the same'],
        ),
      ],
      wrap: 'Choose a client on the same tab for their own report, their target and a pathway to reach it.',
    },
    {
      id: 'an-warehouse',
      title: 'The warehouse twin',
      why: 'A warehouse can only unload, store, pick and load so much in a day, and the busiest step decides when orders miss their truck. The [[warehouse twin]] plays a day at a site minute by minute, many times over, so you can see where people, docks or space run out and what another shift would do, before you hire anyone.',
      minutes: 4,
      steps: [
        openScreen('network'),
        {
          id: 'layout',
          do: 'Give the twin a site to work on.',
          hint: 'Open the “Warehouse twin” tab. If no site has a layout yet, press “Use sample layouts”. If sites are already there, press “Edit” on one, change nothing or a figure you like, and press Save.',
          show: { route: 'network', click: ['Warehouse twin'] },
          check: (c) => did(c, 'WH_SETUP_SET'),
          done: 'The twin is running the day at that site.',
        },
        question(
          'runs',
          'Each figure is the middle of 30 runs of the day. Why run it so many times?',
          'Trucks arrive late or early and orders vary, so no two days are the same. Thirty runs give the likely figure and the range around it.',
          'Days vary, and the runs show the likely figure and its range',
          ['To make the computer work harder', 'Because the warehouse has 30 docks', 'One run would be the exact answer'],
        ),
        question(
          'busiest',
          'What does the “busiest step” tell you?',
          'Look at the “As planned” box: it names the step where work piles up most often. Adding people anywhere else changes little.',
          'Where work piles up, so that is where help makes a difference',
          ['Which worker is fastest', 'Which client sends the most orders', 'The step with the most staff'],
        ),
      ],
      wrap: 'Try a what-if (another shift, people on the busiest step, a peak day) and compare it with the plan side by side.',
    },
  ],
};
