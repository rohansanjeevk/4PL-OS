// The Academy's admin track (#543, part B): places and master data, the product master, roles, the limits for
// moves ordered alone, and settings.
import type { Track } from '../academy';
import { did, done, openScreen, question } from './steps';

export const ADMIN: Track = {
  id: 'admin',
  title: 'Admin',
  blurb: 'Setting the OS up for the business: [[master data]], the [[product master]], who may do what, the limits for moves ordered alone and the team’s settings. These steps need admin access.',
  badge: 'Steady hand',
  lessons: [
    {
      id: 'ad-places',
      title: 'Add a new place',
      why: 'Every list, map, distance and emissions figure in the OS comes from its [[master data]]: the clients, carriers and places the team works with. A place that is missing or in the wrong spot gives wrong distances and wrong arrival times. Kestrel has just opened a new warehouse at Chakan, near Pune, and wants deliveries there.',
      minutes: 4,
      situation: 'new-place',
      steps: [
        openScreen('network'),
        {
          id: 'add',
          do: (f) => `Add the ${f.name} as a place.`,
          hint: (f) => `Open the “Master data” tab, then “Places”. Type “${f.search}” in Name and pick it from the list (or type the position yourself: latitude ${f.lat}, longitude ${f.lon}). Set Type to a distribution centre, Country ${f.country}, check the pin on the map and press Add. Name it “${f.name}”.`,
          show: { route: 'network', click: ['Master data', 'Places'] },
          check: (c) => did(c, 'REF_LOCATION_SET', (e) => !e.removed && /chakan/i.test(String((e.location as { name?: string })?.name ?? '')) && (e.location as { kind?: string })?.kind === 'dc'),
          done: 'Added, and offered in every list from now on.',
        },
        question(
          'why-pos',
          'Why does a new place need its position on the map?',
          'The line beside the Add button says it: the position is used for the globe, distances and emissions.',
          'Distances, arrival times and emissions are worked out from it',
          ['Only to draw a pin', 'Carriers need it to bill', 'It is not needed'],
        ),
      ],
      wrap: 'Clients, carriers and lanes are added the same way, or from a spreadsheet with “Import from Excel”, checked row by row first.',
    },
    {
      id: 'ad-products',
      title: 'Add an item to the product master',
      why: 'To plan how many trucks an order needs, print carton labels and count pieces, the OS needs each item’s size and weight. Without them it guesses from the type of goods and says so. The [[product master]] holds the real figures. Kestrel is about to ship a new washing machine.',
      minutes: 4,
      situation: 'new-item',
      steps: [
        openScreen('network'),
        {
          id: 'add',
          do: (f) => `Add item ${f.sku} with its size and weight.`,
          hint: (f) => `Open “Master data”, then “Items”. Fill in SKU ${f.sku}, Client KES, Description “${f.description}”, Length ${f.l}, Width ${f.w} and Height ${f.h} (metres), Gross kg ${f.grossKg}, tick Fragile and This side up, and press “Add item”.`,
          show: { route: 'network', click: ['Master data', 'Items'] },
          check: (c) =>
            did(c, 'PRODUCT_SET', (e) => {
              const p = e.product as { sku?: string; grossKg?: number; l?: number; w?: number; h?: number };
              return !e.removed && String(p?.sku ?? '').trim().toUpperCase() === String(c.facts.sku) && Math.abs((p.grossKg ?? 0) - Number(c.facts.grossKg)) < 1 && !!p.l && !!p.w && !!p.h;
            }),
          done: 'Saved. Load plans and labels use these figures from now on.',
        },
        question(
          'why',
          'What happens for an item that is not in the product master?',
          'The OS falls back to a guess from the type of goods, or a standard pallet, and marks the plan as assumed so nobody takes it for fact.',
          'The OS guesses from the type of goods and marks the plan as assumed',
          ['The order cannot be shipped', 'The carrier measures it', 'The OS uses zero'],
        ),
      ],
      wrap: 'For many items at once, use “Import items” with a spreadsheet; each row is checked before it is saved.',
    },
    {
      id: 'ad-roles',
      title: 'Roles: who may do what',
      why: 'Not everyone should be able to change a client’s rates or approve a payment. Each person has a [[role]]: viewers read, contributors run the day, admins change what the business has agreed. The OS enforces it in its core, not just on the screen, so a mistake or a curious click cannot slip through.',
      minutes: 3,
      steps: [
        openScreen('data'),
        question(
          'approve',
          'Who may approve a carrier invoice?',
          'Scroll to “Roles” on this screen. It lists what only admins may do: rates, rate cards, approving invoices and settlements, and more.',
          'An admin',
          ['Any contributor', 'A viewer', 'The carrier'],
          { show: { route: 'data', target: 'Roles' } },
        ),
        question(
          'viewer',
          'What can a viewer do?',
          'Read the first sentence under “Roles”.',
          'Read everything and change nothing',
          ['Approve invoices', 'Change rates', 'Only see their own shipments'],
        ),
        question(
          'refused',
          'A contributor finds a way to send a rate card change from another screen. What happens?',
          'The kernel checks every change against the writer’s role, whatever the screen shows, and the database checks again.',
          'The OS refuses it, whatever the screen shows',
          ['It is saved but marked', 'It is saved', 'An admin is emailed'],
        ),
      ],
      wrap: 'An admin can press “See as contributor” or “See as viewer” to check what others see, and return with one click.',
    },
    {
      id: 'ad-limits',
      title: 'Limits for moves ordered alone',
      why: 'The ops room can order small fixes by itself, such as a faster truck when one breaks down, but only within limits an admin sets, and only moves that have earned it. The limit starts at zero, so nothing is ordered alone until an admin decides. Every change of the limits and every move ordered alone is recorded.',
      minutes: 4,
      steps: [
        openScreen('ops'),
        {
          id: 'raise',
          do: 'Let the ops room act alone on moves up to ₹5,000.',
          hint: 'On the right of the Ops room, find “Autonomy”. Choose “Act alone”, type 5000 in “May order alone up to (₹ per move)”, and press “Save limits”. Only an admin can do this.',
          show: { route: 'ops', target: 'Autonomy' },
          check: (c) => did(c, 'OPS_LIMITS_SET', (e) => e.level === 2 && Number(e.perActionInr) > 0),
          done: 'Saved, with your name. The line at the top of Autonomy says what may now be ordered alone.',
        },
        question(
          'over',
          'A move would cost ₹12,000, over the limit. What happens?',
          'Anything above the limit, or of a kind that has not earned it, waits in a plan for a person to approve.',
          'It waits for a person to approve it',
          ['It is ordered anyway', 'It is split into smaller moves', 'The limit rises by itself'],
        ),
        {
          id: 'back',
          do: 'This was practice: set Autonomy back to “Propose”.',
          hint: 'In Autonomy choose “Propose” and press “Save limits”. Every move then waits for a person again.',
          show: { route: 'ops', target: 'Autonomy' },
          check: (c) => {
            const up = done(c, 'OPS_LIMITS_SET', (e) => e.level === 2 && Number(e.perActionInr) > 0)[0];
            return !!up && did(c, 'OPS_LIMITS_SET', (e) => Number(e.level) < 2 && e.recordedAt >= up.recordedAt && e.id !== up.id);
          },
          done: 'Back to proposing only.',
        },
      ],
      wrap: 'Moves ordered alone are listed under “Moves that acted alone”, with the limits in force when each was ordered.',
    },
    {
      id: 'ad-settings',
      title: 'Change a setting, then put it back',
      why: 'The team decides when a shipment counts as late: the [[SLA]] thresholds. They start from common defaults; changing them changes which [[exceptions|Exception]] are raised, for every open shipment at once. Every change is recorded, and a reset brings back the default.',
      minutes: 3,
      steps: [
        openScreen('data'),
        {
          id: 'change',
          do: 'Change how late a road delivery may run before it is flagged.',
          hint: 'Under “SLA thresholds by mode” press “Edit thresholds”. On the road row, change the first box, under “ETA drift” (the hours of delay allowed before a delivery is flagged), for example to 6, and press Save on that row.',
          show: { route: 'data', target: 'SLA thresholds by mode' },
          check: (c) => did(c, 'SLA_SET', (e) => e.scope === 'mode' && e.key === 'road' && e.values != null),
          done: 'Saved. Open exceptions on road shipments are checked against the new figure straight away.',
        },
        question(
          'who-sees',
          'Who is affected by the change you made?',
          'The note under the heading says it: a change applies to every open shipment and exception at once, and is recorded with who made it.',
          'Everyone: it applies to every open shipment at once, with your name on it',
          ['Only you', 'Only new shipments next month', 'Only the client you were looking at'],
        ),
        {
          id: 'reset',
          do: 'Put the road threshold back to the default.',
          hint: 'In edit mode, press Reset on the road row, then Done.',
          show: { route: 'data', target: 'SLA thresholds by mode' },
          check: (c) => {
            const set = done(c, 'SLA_SET', (e) => e.scope === 'mode' && e.key === 'road' && e.values != null)[0];
            return !!set && did(c, 'SLA_SET', (e) => e.scope === 'mode' && e.key === 'road' && e.values == null && e.recordedAt >= set.recordedAt);
          },
          done: 'Back to the default, and both changes are in the record.',
        },
      ],
      wrap: 'The same screen holds the exception clocks by client tier, lateness costs, roles and alert settings.',
    },
    {
      id: 'ad-sharing',
      title: 'The data-sharing agreement',
      why: 'A team can choose to share some of its data, anonymised, so every team gets better price benchmarks, matching, models and lessons, in return for a lower price. Each use is switched on separately by an admin, under written terms, and some things are never shared whatever is switched on. Knowing exactly what leaves the team, and what never does, is what makes the choice safe.',
      minutes: 4,
      steps: [
        openScreen('data'),
        question(
          'never',
          'Which of these is never shared, whatever is switched on?',
          'Scroll to “Data sharing” at the bottom of this screen and read “Never shared, whatever is switched on”.',
          'Client and carrier names, references and margins',
          ['Lane prices rounded and grouped by region', 'Counts of shipments by week', 'Planned transit times by region'],
          { show: { route: 'data', target: 'Data sharing' } },
        ),
        {
          id: 'on',
          do: 'In the sandbox, switch on “Lessons and playbooks” and save.',
          hint: 'In “Data sharing”, tick “Lessons and playbooks”, read what it shares and how it is anonymised, then press “Agree to terms version … and save”. Only an admin can do this; in the sandbox nothing could ever be shared.',
          show: { route: 'data', target: 'Data sharing' },
          check: (c) => did(c, 'DATA_SHARING_SET', (e) => (e.uses as { lessons?: boolean } | undefined)?.lessons === true),
          done: 'Recorded under “Changes”, with your name, the time and the terms version.',
        },
        question(
          'sandbox',
          'What does consent you record in the sandbox do?',
          'Read the line under “Your plan”: in the sandbox, consent applies to the sandbox only, its rows are simulated, and only the live workspace’s agreement counts.',
          'Nothing leaves: only the live workspace’s agreement counts',
          ['It shares the live data too', 'It shares the practice rows', 'It turns sharing on for every team'],
        ),
        {
          id: 'off',
          do: 'This was practice: switch it off again and save.',
          hint: 'Untick “Lessons and playbooks” and press the save button again. Switching a use off stops sharing for it from that moment.',
          show: { route: 'data', target: 'Data sharing' },
          check: (c) => {
            const on = done(c, 'DATA_SHARING_SET', (e) => (e.uses as { lessons?: boolean } | undefined)?.lessons === true)[0];
            return !!on && did(c, 'DATA_SHARING_SET', (e) => (e.uses as { lessons?: boolean } | undefined)?.lessons === false && e.recordedAt >= on.recordedAt && e.id !== on.id);
          },
          done: 'Off again, and both changes are in the history.',
        },
      ],
      wrap: 'When the terms change, every use goes off until an admin agrees again. Playbooks reach other teams only while “Lessons and playbooks” is on in the live workspace.',
    },
    {
      id: 'ad-contracts-register',
      title: 'Read the contract register and its renewal calendar',
      why: 'Contracts lapse quietly: a notice deadline passes, an obligation on either side slips, and the business renews on yesterday’s terms by default. One register for client, carrier and warehouse contracts, with notice dates and obligations tracked, makes the lapse visible while there is still time to act.',
      minutes: 5,
      steps: [
        openScreen('analytics'),
        {
          id: 'practice',
          do: 'Add the practice contract and find its three flags.',
          hint: 'Open the “Contracts” tab. In the sandbox, press “Add a practice contract”. It shows a notice deadline that has passed, an obligation of theirs overdue, and indexation that has not reached the client rates. Needs admin access.',
          show: { route: 'analytics', click: ['Contracts'] },
          check: (c) => did(c, 'CONTRACT_RECORD_SET', (e) => (e.record as { id?: string })?.id === 'practice-client-contract'),
          done: 'On the register, with its renewal date, overdue obligation and missed indexation all flagged.',
        },
        question(
          'notice',
          'The practice contract ends in 45 days with 60 days’ notice. What does the calendar say?',
          'The renewal calendar counts the notice deadline, not just the end date.',
          'The notice deadline has already passed',
          ['Nothing to do for 45 days', 'It ended 15 days ago', 'Notice is due on the end date'],
        ),
        {
          id: 'obligation',
          do: 'Add an obligation of ours to the practice contract.',
          hint: 'Select the practice contract in the register. Under “Obligations”, choose “Ours”, say what must happen, give it a due date and press “Add obligation”.',
          show: { route: 'analytics', click: ['Contracts'] },
          check: (c) => did(c, 'CONTRACT_OBLIGATION_SET', (e) => (e.obligation as { side?: string })?.side === 'ours'),
          done: 'Tracked beside theirs, and it will flag itself overdue if the date passes.',
        },
      ],
      wrap: 'Client contracts and carrier rate cards reach the register by themselves; warehouse agreements and indexation are recorded once, with version history from then on.',
    },
    {
      id: 'ad-contracts-missed-value',
      title: 'Missed value: tiers, indexation and expired rates',
      why: 'Money agreed in a contract leaks when nobody checks it was applied: a volume tier the month reached but the invoice ignored, fuel billed above the index clause, an expired rate still billed, an annual uplift that never reached the client’s rates. The detectors flag each with evidence, counted once.',
      minutes: 4,
      steps: [
        openScreen('analytics'),
        question(
          'counted',
          'The same invoice line is flagged by two detectors. How many times does its money count?',
          'The Contracts heading says missed value is counted once; the register de-duplicates by finding and invoice line.',
          'Once: the same rupee is never counted twice',
          ['Twice, once per detector', 'As many times as it is flagged', 'Not at all'],
        ),
        question(
          'expired',
          'An invoice is billed after its rate card expired, and no renewed rate is on file. What figure does the flag claim?',
          'Look at an expired-rate flag’s evidence: it states what was billed and says no recoverable figure is claimed.',
          'None: it flags the billing and says what is not known',
          ['The whole invoice, as recoverable', 'Last year’s rate difference', 'A round estimate'],
        ),
        question(
          'raise',
          'A missed-value flag prices ₹40,000. What happens next?',
          'A flag is not a claim: it feeds the recovery findings as evidence for a person.',
          'A person reads the evidence and decides what to raise',
          ['The carrier is billed automatically', 'The client is credited automatically', 'The contract renews itself'],
        ),
      ],
      wrap: 'Volume tiers and fuel/FX indexation come from the same detectors as recovery findings, so the register and the findings can never disagree about the money.',
    },
  ],
};
