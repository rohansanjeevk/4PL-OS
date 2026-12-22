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
      id: 'ad-governance-duplicate',
      title: 'Merge a duplicate carrier through an approval',
      why: 'A carrier entered twice splits its history: half its legs, invoices and scorecard sit under each record, and every plan that trusts [[master data]] reads a half-truth. Governance detects likely duplicates and merges them through an approval under one canonical id, without rewriting the history that named the duplicate.',
      minutes: 5,
      steps: [
        openScreen('network'),
        {
          id: 'propose',
          do: 'Propose merging a duplicate carrier into the record that stays.',
          hint: 'Open “Master data”, then “Governance”. In the sandbox, press “Add a practice duplicate carrier” first if no duplicate is listed. Under “Likely duplicates”, read why the pair matched, then press “Propose keeping …” for the original record. Needs admin access to add the practice duplicate.',
          show: { route: 'network', click: ['Master data', 'Governance'] },
          check: (c) => did(c, 'MASTER_CHANGE_PROPOSED', (e) => (e.proposal as { kind?: string })?.kind === 'merge'),
          done: 'Proposed, with the reason on record. It now waits for another admin.',
        },
        question(
          'who-approves',
          'Who can approve the merge you just proposed?',
          'Look at the proposal under “Change proposals”: the Approve button is closed to you, with the reason beside it.',
          'Another admin: the proposer cannot decide their own proposal',
          ['You, straight away', 'The carrier', 'Nobody: merges happen by themselves'],
        ),
        question(
          'history',
          'Once approved, what happens to shipments and invoices that named the duplicate?',
          'The Governance heading says it: history stays as written and counts under the survivor.',
          'They keep the id they were written with and count under the canonical record',
          ['They are rewritten to the new id', 'They are deleted', 'They stop counting anywhere'],
        ),
      ],
      wrap: 'The duplicate leaves every list, its old id still resolves to the survivor, and data quality, analytics and carrier scorecards group it under the canonical carrier.',
    },
    {
      id: 'ad-governance-quality',
      title: 'Read a quality score and name a domain owner',
      why: 'A score nobody can explain is decoration. Each master domain — places, parties, items, rates, contracts — is scored rule by rule, the failing rules are named with the records that fail them, and a domain with no owner is itself a failing rule.',
      minutes: 4,
      steps: [
        openScreen('network'),
        {
          id: 'owner',
          do: 'Name an owner for one master domain.',
          hint: 'Open “Master data”, then “Governance”. On any domain card under “Quality by domain”, type a name in the owner box and press “Save owner”. Needs admin access.',
          show: { route: 'network', click: ['Master data', 'Governance'] },
          check: (c) => did(c, 'MASTER_OWNER_SET', (e) => typeof e.owner === 'string' && e.owner.trim().length > 0),
          done: 'Named, with your name and the date on the event.',
        },
        question(
          'failing',
          'A domain scores 82. Where do you see what to fix first?',
          'Each domain card lists its failing rules with the records that fail them.',
          'On its card: the failing rules are named, with counts and the records',
          ['Nowhere: the score is the whole story', 'In the carrier’s invoice', 'Only an auditor can see it'],
        ),
        question(
          'empty',
          'A domain holds no records yet. What is its score?',
          'Look for a domain with no records on the Governance tab: it shows a dash, not a number.',
          'No score: an empty domain never shows a fake 100',
          ['100, because nothing is wrong', '0, because nothing is right', 'The average of the other domains'],
        ),
      ],
      wrap: 'Quality is also scored per client over the records that belong to that client, so a client whose items and contracts are thin shows it before planning trips over it.',
    },
    {
      id: 'ad-tdabc-rates',
      title: 'Set the activity times and rates behind cost-to-serve',
      why: 'Freight is only part of what an order costs. Handling, storage, picking, exceptions, claims and admin time take people\u2019s minutes, and small or exception-heavy orders take far more of them per rupee of revenue. Time-driven activity-based costing prices that time with a time equation per activity \u2014 base minutes plus minutes per piece, warehouse day, order line, exception or claim \u2014 at a cost per hour. Those times and rates are master data: an admin sets them, with the source each came from, and until then the screen says they are assumptions.',
      minutes: 4,
      steps: [
        openScreen('analytics'),
        {
          id: 'set',
          do: 'Set the activity times and rates, with a source for each.',
          hint: 'Open the \u201cCost to serve\u201d tab and scroll to \u201cActivity times and rates\u201d. Press \u201cSet times and rates (admin)\u201d, check each time equation, replace the source \u201cAssumption\u201d with where the figure really comes from (a time study, a wage sheet), and save. Needs admin access.',
          show: { route: 'analytics', click: ['Cost to serve'] },
          check: (c) => did(c, 'TDABC_RATES_SET', (e) => Array.isArray(e.rates) && (e.rates as { source?: string }[]).every((r) => r.source && !/assumption/i.test(r.source))),
          done: 'Saved as master data. Every estimated activity figure now uses your times and rates, with their sources.',
        },
        question(
          'apart',
          'The estimated activity cost for a client is \u20b92 lakh and its measured contribution is \u20b95 lakh. What is its profit?',
          'Look at the profile table: measured columns and the estimated activity column are separated by a line, and the text above says estimates are never added to measured figures.',
          'You cannot say by adding or subtracting them: one is measured, the other is an estimate kept apart',
          ['\u20b93 lakh', '\u20b97 lakh', '\u20b95 lakh, the estimate does not count'],
        ),
      ],
      wrap: 'Changing a rate moves only the estimates. Measured revenue, freight and contribution never move, so the two can be read side by side without mixing fact and assumption.',
    },
    {
      id: 'ad-whale-curve',
      title: 'Read the whale curve and test a minimum order',
      why: 'In most logistics books a few clients earn more than the whole business keeps, and a tail of small, demanding orders gives part of it back. The whale curve lines clients up best measured contribution first and cumulates: it peaks, then unprofitable clients pull it down. Cost per order by profile shows which order shapes lose money, and the what-ifs test the usual answers \u2014 a minimum order, delivering less often, a different service level \u2014 before anyone talks to a client.',
      minutes: 4,
      steps: [
        openScreen('analytics'),
        question(
          'peak',
          'The whale curve peaks after 6 of 20 clients and then falls. What does the fall mean?',
          'Open the \u201cCost to serve\u201d tab and read the line under \u201cWhale curve\u201d: it names the peak and what the rest give back.',
          'The remaining clients lose money between them, giving back part of what the first six earned',
          ['The data is incomplete', 'The last clients are the newest', 'Revenue is falling'],
          { show: { route: 'analytics', click: ['Cost to serve'] } },
        ),
        question(
          'min',
          'A minimum-order what-if shows orders below it with negative measured contribution. What has the OS decided?',
          'Read the what-if line: it reports the below-minimum orders\u2019 measured contribution and estimated activity cost apart, and says measured figures do not move in a what-if.',
          'Nothing: it shows the figures apart so a person can decide whether to reprice, consolidate or walk away',
          ['Those orders are refused from now on', 'Their price rises automatically', 'They are merged into other orders'],
        ),
      ],
      wrap: 'Repricing uses the same screen: a group below the target margin shows the price rise that would reach it, from measured costs only.',
    },
  ],
};
