// Practising as a shipper (#494, part 2): the sandbox's "Practise as" switch, the screens and figures a shipper team
// does not have, and the practice shipper's plants and carriers (kernel/practiceshipper.ts). Every answer is on screen;
// the switch itself is kept in the browser, not the log, so the steps ask about what it changes rather than check it.
//
// The step texts do not name a hidden tab, so `tracksFor` (teamkind.ts) keeps this track for a shipper team too.
import type { Track } from '../academy';
import { openScreen, question } from './steps';
import { PRACTICE_COMPANY, PRACTICE_PLANT_IDS } from '../practiceshipper';

export const SHIPPER_TRACK: Track = {
  id: 'shipper-practice',
  title: 'Practising as a shipper',
  blurb: 'The same OS for a company that buys freight for itself: what a shipper team does not see, and a practice shipper with three plants and its own carriers.',
  badge: 'Both sides of the desk',
  lessons: [
    {
      id: 'shipper-hidden',
      title: 'What a shipper team does not see',
      why: 'A 4PL runs freight for clients and bills them, so it has client billing, margin, quotes and updates to clients. A shipper buys freight for itself: it tracks, audits carrier invoices, tenders, files claims and counts emissions just the same, but has no clients to bill and no margin to show. A shipper team’s screens leave that layer out, and the word “client” reads as “business unit”. In the sandbox you can practise either way.',
      minutes: 4,
      steps: [
        question(
          'switch',
          'In the header, set “Practise as” to “Practise as a shipper”. What does the line that appears under the header say about the data?',
          'The “Practise as” list is next to the Sandbox button at the top. Pick the shipper, then read the amber line under the header.',
          'It is simulated',
          ['It is your team’s live data', 'It comes from your carriers', 'It is a copy of last month'],
        ),
        openScreen('audit'),
        question(
          'audit-tabs',
          'Compare the Audit tabs with what a 4PL sees. Which of these is not there for a shipper?',
          'Read the row of tabs across the top of Audit. Carrier invoices, claims and recoveries are a shipper’s work too; billing your own clients is not.',
          'Client billing',
          ['Invoices', 'Claims', 'Recoveries'],
          { show: { route: 'audit' } },
        ),
        openScreen('analytics'),
        question(
          'measures',
          'In Analytics, open Explore. Which measure can a shipper team no longer pick?',
          'Open the Explore tab and read the measure buttons. A shipper’s own freight cost stays; what it earns from clients does not exist.',
          'Gross margin',
          ['On time', 'Cost per kg', 'Exceptions per shipment'],
          { show: { route: 'analytics', click: ['Explore'] } },
        ),
        question(
          'word',
          'Open Shipments. What does the filter that lists clients for a 4PL list for a shipper?',
          'Open Shipments from the rail and read the first option of the filter above the table.',
          'Business units',
          ['Carriers', 'Countries', 'Nothing: the filter is gone'],
          { show: { route: 'shipments' } },
        ),
      ],
      wrap: 'One OS, two kinds of team. A live team’s kind is set when the team is made; in the sandbox the switch is yours. Switch back to “Practise as a 4PL” to see every screen again.',
    },
    {
      id: 'shipper-plants',
      title: 'The practice shipper: three plants and its own carriers',
      why: `While you practise as a shipper, the sandbox simulates ${PRACTICE_COMPANY.name}, a fictional maker of pumps and motors. Its three plants stand where a 4PL’s clients would, as business units, and it books only its own panel of carriers. Every figure is simulated and says so.`,
      minutes: 4,
      steps: [
        {
          id: 'simulate',
          do: 'With “Practise as a shipper” chosen, simulate some shipments.',
          hint: 'Open Sim & data from the rail and press the button that creates active shipments (or the one that adds 60 days of history). In the guided demo, “Load the demo data” does the same.',
          show: { route: 'data' },
          check: (c) => c.since.some((e) => e.type === 'SHIPMENT_CREATED' && PRACTICE_PLANT_IDS.includes((e as { plan?: { clientId?: string } }).plan?.clientId ?? '')),
          done: `New shipments belong to ${PRACTICE_COMPANY.short}’s plants, and sample orders you make now are the plants’ orders too (Halden items, references starting PO-HAL-). Sample records from practising as a 4PL are hidden while you practise as a shipper — nothing is deleted, and they come back when you switch back.`,
        },
        question(
          'plant',
          'Open Shipments. Which of these is one of the practice shipper’s business units?',
          'Open the business unit filter above the shipments table and read the list.',
          'Manesar plant',
          ['Kestrel Home Appliances', 'Bhiwandi DC', 'Aurum Pharma'],
          { show: { route: 'shipments' } },
        ),
        question(
          'carriers',
          'Open a new ocean shipment. Which ocean lines does the practice shipper use?',
          'Click a shipment that goes by sea and read the carrier on its ocean leg; try two or three.',
          'Maersk and Hapag-Lloyd',
          ['CMA CGM and Ocean Network Express', 'Every ocean line on record', 'None: it ships by road only'],
          { show: { route: 'shipments' } },
        ),
      ],
      wrap: 'The practice shipper is sample data and runs only in the sandbox. A live shipper team plans and tracks its own shipments; nothing simulated reaches it.',
    },
  ],
};
