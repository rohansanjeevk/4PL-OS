// Every Academy track, in the order the Academy lists them (#542). A new track is a file in this folder added here;
// `lessonErrors` in academycheck.ts, run by tests/logic/academytest.ts, checks it. The team's own playbooks are a further
// track built from the log (`withTeamTrack` in fromteam.ts, read by ui/useTracks.ts).
import type { Track } from '../academy';
import { FIRST_DAY } from './firstday';
import { TOWER } from './tower';
import { ROAD } from './road';
import { OCEAN_AIR } from './oceanair';
import { MONEY } from './money';
import { CLIENTS_CARRIERS } from './clients';
import { ANALYTICS_PLANNING } from './analytics';
import { ADMIN } from './admin';
import { withNewLessons } from './newfeatures';
import { BEFORE_PAYING_LESSON } from './beforepaying';
import { HABITS_LESSON } from './habits';
import { PATHS_TRACK } from './paths';
import { IBP_CYCLE_TRACK } from './ibpcycle';
import { LONG_HORIZON_TRACK } from './longhorizon';
import { CAPA_TRACK } from './capa';
import { SHIPPER_TRACK } from './shipper';
import { PASSPORT_TRACK } from './passport';
import { EVOLUTION_TRACK } from './evolution';
import { PREDICTIONS_LESSON } from './predictions';
import { ASK_SCREEN_TRACK } from './askscreen';
import { BACKHAUL_LESSON } from './backhaul';
import { DEPARTURE_LESSON } from './departure';
import { STREET_TURN_LESSON } from './streetturn';
import { OVERSIZE_LESSON } from './oversize';
import { CREDIT_EXPOSURE_LESSON } from './creditexposure';
import { RECALL_TRACE_LESSON } from './recalltrace';
import { CONNECTION_WATCH_LESSON } from './connectionwatch';
import { PACKAGING_LESSON } from './packaging';

// the lessons on features merged since 20 December (#699) are added to these tracks by `withNewLessons`
export const TRACKS: Track[] = withNewLessons([
  FIRST_DAY,
  { ...TOWER, lessons: [...TOWER.lessons, HABITS_LESSON, RECALL_TRACE_LESSON, CONNECTION_WATCH_LESSON] }, // what your own decisions show (#1413), recall trace (#2339), connection watch (#2343)
  { ...ROAD, lessons: [...ROAD.lessons, BACKHAUL_LESSON, DEPARTURE_LESSON, OVERSIZE_LESSON, PACKAGING_LESSON] }, // return loads (#2306), when to leave (#2310), oversize (#2321), returnable packaging (#2347)
  { ...OCEAN_AIR, lessons: [...OCEAN_AIR.lessons, STREET_TURN_LESSON] }, // street turns (#2314)
  { ...MONEY, lessons: [...MONEY.lessons, BEFORE_PAYING_LESSON, CREDIT_EXPOSURE_LESSON] }, // checking invoices as they arrive (#1403), client credit exposure (#2332)
  CLIENTS_CARRIERS,
  { ...ANALYTICS_PLANNING, lessons: [...ANALYTICS_PLANNING.lessons, PREDICTIONS_LESSON] }, // reading the prediction scorecard (#1404)
  ADMIN,
  ASK_SCREEN_TRACK, // asking for and keeping a page (#1411)
  PATHS_TRACK, // choosing a path (#729)
  IBP_CYCLE_TRACK,
  LONG_HORIZON_TRACK, // the long horizon, IBP part 6 (#718)
  CAPA_TRACK,
  SHIPPER_TRACK, // practising as a shipper (#494)
  PASSPORT_TRACK, // battery passport preparation (#1037)
  EVOLUTION_TRACK, // how the OS improves its own predictions (#1041)
]);
