// A made-up six months of tracking history with known answers (#1405): every shipment follows one of a few written stories,
// so what the replay must say about each is worked out by hand here, not by the replay. Simulated, and the page says so (rule 8).
import { rng } from './ids';

const H = 3600_000;
const D = 24 * H;
const IST = 5.5 * H;
/** India time, as an export writes it: 2026-03-04 14:00 */
const text = (t: number) => new Date(t + IST).toISOString().slice(0, 16).replace('T', ' ');

export const PAST_SAMPLE_NAME = 'Sample company (made up)';
const HEAD = ['Shipment', 'Step', 'Planned date', 'Actual date', 'Expected date', 'Received', 'Mode', 'Place'];

/** What a story must come out as, for the app and for the plain rule, at one day's notice. */
export type Answer = 'caught' | 'withdrawn' | 'tooLate' | 'never' | 'false' | 'quiet';
interface Told {
  app: Answer;
  plain: Answer;
  /** the app's answer when updates with no received time are known a day later, where it differs */
  later?: Answer;
  late: boolean;
}
type Update = { step: number; act?: number; est?: number; got?: number | null };
interface Story extends Told {
  steps: 'sea' | 'road' | 'shortroad';
  share: number;
  /** what departs from plan: hours from the plan's day 0 at 00:00. A step not named happens at its planned hour, received an hour later */
  tell: Update[];
  /** the last step has no date: it was never delivered */
  lost?: boolean;
}
// planned hours from day 0, 00:00 India time
const STEPS = {
  sea: { mode: 'Ocean', codes: ['Departed', 'Arrived', 'Discharged', 'Customs cleared', 'Delivered'], at: [12, 20 * 24 + 12, 21 * 24 + 12, 23 * 24 + 12, 26 * 24 + 12], places: ['Shanghai', 'Nhava Sheva', 'Nhava Sheva', 'Nhava Sheva', 'Pune'] },
  road: { mode: 'Road', codes: ['Picked up', 'Arrived', 'Delivered'], at: [12, 3 * 24 + 12, 4 * 24 + 12], places: ['Pune', 'Delhi', 'Delhi'] },
  shortroad: { mode: 'Road', codes: ['Picked up', 'Delivered'], at: [12, 2 * 24 + 12], places: ['Mumbai', 'Nagpur'] },
};
const day = (d: number, h = 12) => d * 24 + h;
/** Each at its planned hour unless told otherwise. The looks are at 08:00. */
export const STORIES: Record<string, Story> = {
  // on plan throughout
  steady: { steps: 'sea', share: 46, late: false, app: 'quiet', plain: 'quiet', tell: [] },
  // on day 10 the carrier says the ship is four days late, and it is: the app knows on day 11, the plain rule on day 21
  slowShip: { steps: 'sea', share: 14, late: true, app: 'caught', plain: 'caught', tell: [{ step: 1, est: day(24), got: day(10) }, { step: 1, act: day(24) }, { step: 2, act: day(25) }, { step: 3, act: day(27) }, { step: 4, act: day(30) }] },
  // the last mile fails: nothing is wrong until delivery is overdue, so both speak a day after the promise was broken
  lastMile: { steps: 'sea', share: 9, late: true, app: 'tooLate', plain: 'tooLate', tell: [{ step: 4, act: day(28) }] },
  // the carrier warns of three days, then takes it back: the app cried wolf, the plain rule did not
  scare: { steps: 'sea', share: 7, late: false, app: 'false', plain: 'quiet', tell: [{ step: 1, est: day(23), got: day(10) }, { step: 1, est: day(20), got: day(15) }] },
  // the same scare, taken back by the look of day 16, and then the last mile fails: nobody was still watching on day 25
  scareThenLate: { steps: 'sea', share: 5, late: true, app: 'withdrawn', plain: 'tooLate', tell: [{ step: 1, est: day(23), got: day(10) }, { step: 1, est: day(20), got: day(15) }, { step: 4, act: day(28) }] },
  // the plain rule's own false start: arrival reported at 10:00 clears its warning of 08:00, and the last mile fails later
  slowNewsLate: { steps: 'sea', share: 4, late: true, app: 'tooLate', plain: 'withdrawn', tell: [{ step: 1, act: day(20, 4), got: day(20, 10) }, { step: 4, act: day(28) }] },
  // never delivered: cleared customs, then nothing until the file ends months later. Overdue at the look of day 27
  lost: { steps: 'sea', share: 3, late: true, app: 'tooLate', plain: 'tooLate', lost: true, tell: [] },
  // delivery is moved out by two days on day 24, after customs: warned with a day and more in hand; nothing is overdue before day 26
  moved: { steps: 'sea', share: 10, late: true, app: 'caught', plain: 'tooLate', tell: [{ step: 4, est: day(28), got: day(24) }, { step: 4, act: day(28) }] },
  // arrived at 04:00 as planned but reported at 10:00: the plain rule speaks at 08:00, the app allows its hours of grace
  slowNews: { steps: 'sea', share: 12, late: false, app: 'quiet', plain: 'false', tell: [{ step: 1, act: day(20, 4), got: day(20, 10) }] },
  // the truck leaves ten hours late and stays late: each step is reported by the next look, so nothing is ever overdue at one
  lateTruck: { steps: 'road', share: 12, late: true, app: 'caught', plain: 'never', tell: [{ step: 0, act: day(0, 22) }, { step: 1, act: day(3, 22) }, { step: 2, act: day(4, 22) }] },
  onTimeTruck: { steps: 'road', share: 24, late: false, app: 'quiet', plain: 'quiet', tell: [] },
  // leaves on time and comes eight hours late the same evening: nobody could have said so at 08:00
  evening: { steps: 'road', share: 6, late: true, app: 'never', plain: 'never', tell: [{ step: 2, act: day(4, 20) }] },
  // a two-day run whose updates carry no received time. Heard of a day later, the late start is overdue at the same look, so it is still caught
  noTimes: { steps: 'shortroad', share: 8, late: true, app: 'caught', plain: 'never', tell: [{ step: 0, act: day(0, 22), got: null }, { step: 1, act: day(2, 22), got: null }] },
  // the same run on time: heard of a day later, a start that did happen looks overdue, and the app cries wolf
  noTimesFine: { steps: 'shortroad', share: 10, late: false, app: 'quiet', later: 'false', plain: 'quiet', tell: [{ step: 0, act: day(0), got: null }, { step: 1, act: day(2), got: null }] },
};

export interface PastSample {
  rows: string[][];
  /** by shipment reference */
  answers: Map<string, Told & { story: string }>;
  /** shipments put in to be refused, with why */
  refused: Map<string, 'noPlan' | 'planChanged' | 'noDelivery'>;
}
/** `times`: how many copies of the six months, for measuring a large shipper. */
export function samplePast(times = 1, seed = 1405): PastSample {
  const r = rng(seed);
  const start = Date.UTC(2026, 0, 5) - IST;
  const rows: string[][] = [];
  const out: PastSample = { rows: [HEAD], answers: new Map(), refused: new Map() };
  let n = 0;
  const ref = () => `SMP-${String(10001 + n++)}`;
  const from = () => start + Math.floor(r() * 150) * D;
  const add = (id: string, kind: keyof typeof STEPS, day0: number, tell: Update[], skip?: (i: number) => boolean, lost = false) => {
    const S = STEPS[kind];
    S.codes.forEach((code, i) => {
      if (skip?.(i)) return;
      const planned = i === 1 && tell.some((u) => u.step === 1 && u.act === day(20, 4)) ? day(20, 4) : S.at[i];
      const told = tell.filter((u) => u.step === i);
      if (lost && i === S.codes.length - 1) {
        rows.push([id, code, text(day0 + planned * H), '', '', '', S.mode, S.places[i]]);
        return;
      }
      if (!told.some((u) => u.act != null)) told.push({ step: i, act: planned });
      for (const u of told) {
        const got = u.got === null ? '' : text(day0 + (u.got ?? u.act! + 1) * H);
        rows.push([id, code, text(day0 + planned * H), u.act != null ? text(day0 + u.act * H) : '', u.est != null ? text(day0 + u.est * H) : '', got, S.mode, S.places[i]]);
      }
    });
  };
  for (let c = 0; c < times; c++) {
    for (const [story, s] of Object.entries(STORIES))
      for (let i = 0; i < s.share; i++) {
        const id = ref();
        // a lost one starts early enough for the file to run well past it
        add(id, s.steps, s.lost ? start + i * 20 * D : from(), s.tell, undefined, s.lost);
        out.answers.set(id, { story, app: s.app, plain: s.plain, later: s.later, late: s.late });
      }
    // what a real file also holds: a shipment with no delivery planned, one still on its way when the file ends, one whose plan was overwritten
    const a = ref(), b = ref(), z = ref();
    add(a, 'sea', from(), [], (i) => i === 4);
    out.refused.set(a, 'noPlan');
    add(b, 'sea', from(), [], (i) => i === 4);
    rows.push([b, 'Delivered', text(start + 200 * D), '', '', '', 'Ocean', 'Pune']);
    out.refused.set(b, 'noDelivery');
    const d = from();
    add(z, 'road', d, []);
    rows.push([z, 'Delivered', text(d + 9 * D), '', '', '', 'Road', 'Delhi']);
    out.refused.set(z, 'planChanged');
  }
  // an export is in no useful order
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  out.rows.push(...rows);
  return out;
}
