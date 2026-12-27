// One graphics engine for the page (#1415). Every picture gives it a painter per level (levels.ts) and the engine does
// the rest once: one clock for all of them, none of it running while the tab is hidden or the picture is off screen,
// one frame and no more when nothing moves, a lower level for all when frames slip or the battery is low, and a new
// start when the graphics device is lost. It draws nothing itself, and loads with the first screen that uses it.
import { below, cardLag, LEVELS, lower, Meter, type FrameTimes, type Level, type Reason } from './levels';

export interface Painter {
  canvas: HTMLCanvasElement;
  /** draw the moment `t`, in seconds */
  draw(t: number): void;
  dispose(): void;
  /** called once if the graphics device goes away by itself */
  onLost?: (gone: () => void) => void;
  /**
   * Settles when the graphics card has finished what was sent so far. WebGPU queues frames without holding the page back,
   * so without this a card that falls behind would look smooth to the clock.
   */
  finished?: () => Promise<unknown>;
  /** take the graphics device away, for tests */
  lose?: () => void;
}

/** What the engine needs from the page; a test gives it made-up ones. */
export interface Env {
  now: () => number;
  frame: (f: (t: number) => void) => number;
  cancel: (id: number) => void;
  hidden: () => boolean;
  onHidden: (f: () => void) => () => void;
  /** tells `f` when the element comes on and off screen; returns how to stop */
  watch: (el: Element, f: (seen: boolean) => void) => () => void;
  /** time other work held the page since this was last asked, ms */
  busy: () => number;
}

export interface StageOptions<P extends Painter> {
  host: HTMLElement;
  /** the painter for a level, or null where it does not start here */
  make: (level: Level) => Promise<P | null>;
  /** after each start: give the painter its size, colours and data. It is new, and knows nothing yet */
  ready: (p: P) => void;
  /** the level now in use and what holds it there; `null` when nothing could start */
  onLevel?: (level: Level | null, why: Reason | null) => void;
}
export interface Stage<P extends Painter> {
  painter: () => P | null;
  level: () => Level | null;
  /** something changed: draw it, even when nothing moves */
  redraw: () => void;
  dispose: () => void;
}

interface Running {
  seen: boolean;
  dirty: boolean;
  level: () => Level | null;
  moving: () => boolean;
  draw: (t: number) => void;
  /** absent while its painter has no queue to wait for */
  finished?: () => Promise<unknown>;
  restart: () => void;
}
/** Losing the device twice within this time means the level itself is not safe here. */
const LOST_AGAIN_MS = 60_000;
/** A graphics card this far behind is left to catch up before it is sent another frame. */
const BEHIND_MS = 100;

export class Engine {
  private stages = new Set<Running>();
  private raf = 0;
  private last = 0;
  private start: number;
  private env: Env;
  private meter = new Meter();
  /** how long the graphics card took over the last frame asked about, ms; one question at a time */
  private card = 0;
  private asked: number | null = null;
  /** what holds the level down, by reason; the lowest wins */
  private holds = new Map<Reason, Level>();

  constructor(env: Env) {
    this.env = env;
    this.start = env.now();
    env.onHidden(() => {
      this.pause();
      if (!env.hidden()) this.wake();
    });
  }

  /** The highest level a picture may use now, and what holds it there. */
  limit(): { level: Level; why: Reason | null } {
    let out: { level: Level; why: Reason | null } = { level: 'full', why: null };
    for (const [why, level] of this.holds) if (level !== out.level && lower(level, out.level) === level) out = { level, why };
    return out;
  }
  times(): FrameTimes | null {
    return this.meter.times();
  }

  /** Hold every picture at `level` or lower for a reason, or let that reason go with null. */
  hold(why: Reason, level: Level | null) {
    const was = this.limit();
    if (level) this.holds.set(why, level);
    else this.holds.delete(why);
    if (this.limit().level === was.level) return;
    this.meter.reset();
    for (const s of [...this.stages]) s.restart();
  }

  async stage<P extends Painter>(o: StageOptions<P>): Promise<Stage<P>> {
    let painter: P | null = null;
    let level: Level | null = null;
    let gone = false;
    let turn = 0; // a start still under way when another begins is thrown away
    let floor: Level = 'full'; // this picture's own limit, after its device was lost twice
    let lostAt = -Infinity;
    let had: Level | null = null; // the level a lost device was on, until something starts again

    // the first time it starts again at the same level; twice in a minute and this picture goes one down
    const lost = () => {
      if (gone) return;
      const t = this.env.now();
      if (level && t - lostAt < LOST_AGAIN_MS) floor = below(level);
      lostAt = t;
      had = level;
      void begin();
    };
    const begin = async () => {
      const mine = ++turn;
      painter?.dispose();
      painter = null;
      const cap = this.limit();
      const from = lower(cap.level, floor);
      for (const l of LEVELS.slice(LEVELS.indexOf(from))) {
        const p = await o.make(l).catch(() => null);
        if (gone || mine !== turn) return void p?.dispose();
        if (!p) continue;
        painter = p;
        level = l;
        p.onLost?.(() => painter === p && lost());
        try {
          o.ready(p);
        } catch {
          p.dispose();
          painter = null;
          continue; // this level started but could not take the data
        }
        run.dirty = true;
        this.meter.reset();
        // lower than allowed only because nothing better starts here: no reason to give
        const fell = had && had !== l;
        had = null;
        o.onLevel?.(l, fell ? 'lost' : l !== from ? null : from === cap.level ? cap.why : 'lost');
        this.wake();
        return;
      }
      level = null;
      o.onLevel?.(null, null);
    };
    const run: Running = {
      seen: true,
      dirty: true,
      level: () => (painter ? level : null),
      moving: () => !!painter && level !== 'still',
      draw: (t) => {
        try {
          painter?.draw(level === 'still' ? 0 : t);
        } catch {
          lost(); // one picture's fault must not stop the clock for the others
        }
      },
      get finished() {
        return painter?.finished?.bind(painter);
      },
      restart: () => void begin(),
    };
    this.stages.add(run);
    const unwatch = this.env.watch(o.host, (seen) => {
      run.seen = seen;
      if (seen) this.wake();
    });
    await begin();
    return {
      painter: () => painter,
      level: () => level,
      redraw: () => {
        run.dirty = true;
        this.wake();
      },
      dispose: () => {
        gone = true;
        this.stages.delete(run);
        unwatch();
        painter?.dispose();
        painter = null;
      },
    };
  }

  private wanted = (s: Running) => s.seen && (s.dirty || s.moving());

  private wake() {
    if (this.raf || this.env.hidden() || ![...this.stages].some(this.wanted)) return;
    this.last = 0; // the gap since the clock stopped is not a frame
    this.env.busy();
    this.raf = this.env.frame(this.tick);
  }
  private pause() {
    if (this.raf) this.env.cancel(this.raf);
    this.raf = 0;
  }

  private tick = (stamp: number) => {
    this.raf = 0;
    if (this.env.hidden()) return;
    const t0 = this.env.now();
    const t = (t0 - this.start) / 1000;
    let moved = false;
    // a card still busy with an old frame gets no new one: frames in a queue only make the picture later
    const wait = this.asked == null ? 0 : t0 - this.asked;
    const behind = wait > BEHIND_MS;
    for (const s of [...this.stages]) {
      if (!this.wanted(s)) continue;
      if (behind && s.finished) {
        moved ||= s.moving();
        continue;
      }
      moved ||= s.moving();
      s.dirty = false;
      s.draw(t);
    }
    const draw = this.env.now() - t0;
    const slow = this.last > 0 && moved && this.meter.push(Math.max(stamp - this.last, cardLag(Math.max(this.card, wait))), draw, this.env.busy());
    if (moved) this.ask();
    this.last = stamp;
    if ([...this.stages].some(this.wanted)) this.raf = this.env.frame(this.tick);
    if (slow) this.hold('slow', below(this.highest()));
  };
  /** Ask each card in view how long it takes to finish this frame. While it has not answered, it is still at it. */
  private ask() {
    if (this.asked != null) return;
    const waits = [...this.stages].filter((s) => s.seen).flatMap((s) => s.finished?.() ?? []);
    if (!waits.length) return void (this.card = 0);
    const t = (this.asked = this.env.now());
    const end = () => {
      this.asked = null;
      this.card = this.env.now() - t;
    };
    void Promise.all(waits).then(end, end);
  }

  /** The highest level in use: where none reached `full`, going down from `full` would change nothing. */
  private highest(): Level {
    let out: Level = 'still';
    for (const s of this.stages) {
      const l = s.level();
      if (l && s.seen && lower(l, out) === out) out = l;
    }
    return out;
  }
}
