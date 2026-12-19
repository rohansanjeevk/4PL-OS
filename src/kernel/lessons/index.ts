// Every Academy track, in the order the Academy lists them (#542). A new track is a file in this folder added here;
// `lessonErrors` in academy.ts, run by tests/logic/academytest.ts, checks it.
import type { Track } from '../academy';
import { FIRST_DAY } from './firstday';
import { TOWER } from './tower';
import { ROAD } from './road';
import { OCEAN_AIR } from './oceanair';

export const TRACKS: Track[] = [FIRST_DAY, TOWER, ROAD, OCEAN_AIR];
