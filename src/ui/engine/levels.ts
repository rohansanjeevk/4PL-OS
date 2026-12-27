// How much of the machine a picture uses (#1415): four levels, chosen by measured frame time and never by the name of
// the device. A view starts at the highest level that starts here and the engine moves everything down one level when
// frames slip. It does not climb back from that while the page is open, so a picture never flickers between two levels.
// Pure: no DOM, so the rule is tested on made-up frames.

export type Level = 'full' | 'standard' | 'light' | 'still';
/** Highest first. Full is WebGPU, standard WebGL 2, light a 2D canvas, still one frame that never moves. */
export const LEVELS: readonly Level[] = ['full', 'standard', 'light', 'still'];
/** Why the engine holds the level down. */
export type Reason = 'motion' | 'chosen' | 'battery' | 'slow' | 'lost';

export const below = (l: Level): Level => LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(l) + 1)];
/** The lower of two levels. */
export const lower = (a: Level, b: Level): Level => (LEVELS.indexOf(a) >= LEVELS.indexOf(b) ? a : b);

export const LEVEL_TEXT: Record<Level, string> = { full: 'Drawn with WebGPU', standard: 'Drawn with WebGL', light: 'Drawn in 2D', still: 'One still picture' };
export const REASON_TEXT: Record<Reason, string> = {
  motion: 'reduced motion',
  chosen: 'set in this browser',
  battery: 'simpler while the battery is low',
  slow: 'simpler, to keep the page quick',
  lost: 'simpler, after the graphics device stopped',
};

/** A frame longer than this has slipped: under 40 a second, which the eye sees on anything that moves. */
export const SLIP_MS = 25;
/** A graphics card answers a frame or two late even when it keeps up; only a wait past this means it is behind. */
export const CARD_MS = 60;
export const cardLag = (ms: number) => (ms > CARD_MS ? ms : 0);
/** Frames judged together; a level goes only after two such runs in a row were bad. */
export const RUN = 45;
/** Share of slipped frames that makes a run bad. */
export const BAD_SHARE = 0.3;
/** The first frames after a start hold shader compiling and layout, so they are not judged. */
export const WARM_UP = 12;
/** A picture so slow that a run would take many seconds is judged on fewer frames, after this long. */
export const RUN_MS = 2000;
const FEWEST = 4;
const WARM_UP_MS = 1000;

export interface FrameTimes {
  frames: number;
  /** middle and 95th percentile time between frames, and the middle time spent drawing on the main thread, ms */
  medianMs: number;
  p95Ms: number;
  drawMs: number;
}
const at = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];

/** Judges the time between frames. `push` answers true when the level should go down. */
export class Meter {
  private skip = WARM_UP;
  private skipped = 0;
  private n = 0;
  private took = 0;
  private slipped = 0;
  private bad = 0;
  private late = 0; // time in slipped frames, this run
  private ours = 0; // of it, spent drawing
  private theirs = 0; // time other work held the page, this run
  private gaps: number[] = [];
  private draws: number[] = [];

  /** After a level change or a pause: what came before says nothing about what comes next. */
  reset() {
    this.skip = WARM_UP;
    this.skipped = 0;
    this.bad = 0;
    this.fresh();
    this.gaps = [];
    this.draws = [];
  }

  private fresh() {
    this.n = this.took = this.slipped = this.late = this.ours = this.theirs = 0;
  }

  /**
   * One frame: `gap` since the last one, `draw` spent drawing it, and `busy` the long work the browser reported
   * since the last call. A run made late mostly by other work is not the picture's fault and does not count against the
   * level. It is judged over the run because the browser reports long work a frame or two after it happened.
   */
  push(gap: number, draw: number, busy = 0): boolean {
    if (!(gap > 0)) return false;
    if (this.skip > 0 && this.skipped < WARM_UP_MS) {
      this.skip--;
      this.skipped += gap;
      return false;
    }
    this.gaps.push(gap);
    this.draws.push(draw);
    if (this.gaps.length > 240) {
      this.gaps.shift();
      this.draws.shift();
    }
    this.n++;
    this.took += gap;
    this.theirs += busy;
    if (gap > SLIP_MS) {
      this.slipped++;
      this.late += gap;
      this.ours += draw;
    }
    if (this.n < RUN && (this.took < RUN_MS || this.n < FEWEST)) return false;
    const excused = this.theirs > this.late / 2 && this.ours < this.late / 2;
    this.bad = this.slipped / this.n >= BAD_SHARE && !excused ? this.bad + 1 : 0;
    this.fresh();
    if (this.bad < 2) return false;
    this.bad = 0;
    return true;
  }

  /** What was measured lately, or null before there is enough to say. */
  times(): FrameTimes | null {
    if (this.gaps.length < 20) return null;
    return { frames: this.gaps.length, medianMs: at(this.gaps, 0.5), p95Ms: at(this.gaps, 0.95), drawMs: at(this.draws, 0.5) };
  }
}
