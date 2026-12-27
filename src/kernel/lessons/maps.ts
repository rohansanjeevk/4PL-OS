// The Academy lesson on reading the maps (#732), in the Road operations track: what the sharper maps (#705) draw, what is
// simplified on them and which km are estimated. The facts are those of kernel/roads.ts (ROAD_FACTOR, SNAP_KM),
// scripts/gen-roads.mjs (the 0.002 degree snap) and ui/mapkit.ts. Its practice case is one delivered truck, so the
// lanes map has a road lane to show, and the four open orders of `road-orders` on the same lane, to plan a trip.
import type { Lesson, Situation, SituationInput } from '../academy';
import { SITUATIONS } from '../academy';
import { deliveredTruck } from './businesscases';
import { roadOrders } from './opscases';
import { openScreen } from './opsteps';
import { question } from './steps';

export function mapsCase(s: SituationInput): Situation {
  const truck = deliveredTruck(s, 30, false);
  const orders = roadOrders(s);
  return { events: [...truck.events, ...orders.events], facts: { ...truck.facts, ...orders.facts } };
}
SITUATIONS['road-maps'] = mapsCase;

const TRIPS = { route: 'orders', click: ['Trips'] };
export const MAPS_LESSON: Lesson = {
  id: 'rd-maps',
  title: 'Read the maps: what is exact and what is not',
  why: 'A map looks exact even when it is not. The maps here draw real main roads, but in a simpler shape, and some of the km beside them are estimates. Knowing which is which stops you from promising a client something the map does not know. We have put a delivered practice truck on the map and four practice orders on your desk.',
  minutes: 7,
  situation: 'road-maps',
  steps: [
    openScreen('open-orders', 'orders', 'Orders'),
    question(
      'drawn',
      'Plan the trip for your orders and show it on a map. How are its roads drawn?',
      (f) => `Open the “Trips” tab. Set From to ${f.from}, Client to ${f.clientShort} and the day to ${f.readyDay}, and press “Plan trips for … orders”. On the trip, press “Show on a map” and read the end of the text under the map, from “Simplified”.`,
      'As straight links between junctions',
      ['With every bend of the real road', 'Where our trucks have driven', 'From live traffic'],
      { show: TRIPS, done: 'Right. Junctions within about 220 m of each other are also merged into one. The km are still measured along the real road, so the simpler drawing does not make a trip look shorter.' },
    ),
    question(
      'ends',
      'Which of the trip’s km are estimated?',
      'Read the start of the text under the map: km on each class of road first, then the estimated part.',
      'The ends, between a site and a main road',
      ['The km on motorways', 'All of them', 'None of them'],
      { show: TRIPS, done: 'Right. From a site to its nearest junction the OS takes the straight line × 1.3. A leg with an end more than 25 km from a main road on file is estimated like that from start to finish, and the trip map draws it dashed.' },
    ),
    question(
      'zoom',
      (f) => `Now open ${f.from} on the lanes map. What appears as you zoom in?`,
      (f) => `Go to Network, “Lanes map”. In the list “Sites in use”, press ${f.from}: the map frames the site with its road lanes. Press + on it if no roads show yet. On a phone this lesson covers the map: press Close, look, then come back with Academy and “Continue”.`,
      'Main roads and more town names',
      ['Trucks moving on the road', 'Street names and house numbers', 'The gates of the warehouse'],
      { show: { route: 'network', click: ['Lanes map'], target: 'Sites' }, done: 'Right. They are the same simplified roads as on the trip map.' },
    ),
    question(
      'place',
      'You add a new place in Nashik. What can the small map there confirm?',
      'Go to Network, “Master data”, then “Places”. Type Nashik in Name and pick it from the list. The map shows the pin, the main roads and the road to the nearest of your sites. Nothing is saved unless you press Add.',
      'The town and the main roads, not the street',
      ['The exact street and gate', 'That a truck can get in', 'How long the drive takes'],
      { show: { route: 'network', click: ['Master data', 'Places'] }, done: 'Right. Check the exact address with the client.' },
    ),
  ],
  wrap: 'A line on these maps is a route worked out from the roads, not the track a truck drove. On the lanes map, point at a road lane to see its km on each class of road. Outside the countries whose roads are on file, no roads are drawn and road km are the straight line × 1.3.',
};
