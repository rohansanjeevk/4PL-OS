// The graphics engine (#1415): the rule that lowers a level on made-up frames, and the engine on a made-up page: one
// clock for every picture, stopped when hidden or off screen, one frame when nothing moves, down when slow, and a new
// start when the graphics device is lost.
import { ok, done } from './_ok';
import { BAD_SHARE, below, LEVELS, lower, Meter, RUN, WARM_UP, type Level, type Reason } from '../../src/ui/engine/levels';
import { Engine, type Env, type Painter } from '../../src/ui/engine/engine';

ok('four levels, highest first, and still is the floor', LEVELS.join() === 'full,standard,light,still' && below('full') === 'standard' && below('still') === 'still');
ok('the lower of two', lower('full', 'light') === 'light' && lower('still', 'full') === 'still' && lower('light', 'light') === 'light');

// ---- the rule ----
const feed = (m: Meter, n: number, gap: (i: number) => number, draw = 1, busy: (i: number) => number = () => 0) => {
  for (let i = 0; i < n; i++) if (m.push(gap(i), draw, busy(i))) return i + 1;
  return 0;
};
ok('smooth frames never lower the level', feed(new Meter(), 2000, () => 16.7) === 0);
ok('a quick screen does not either', feed(new Meter(), 2000, () => 8.3) === 0);
ok('slow frames lower it after two bad runs, not one', feed(new Meter(), 2000, () => 40) === WARM_UP + 2 * RUN);
ok('the first frames are not judged', feed(new Meter(), 2000, (i) => (i < WARM_UP ? 200 : 16)) === 0);
ok('a few late frames are let go', feed(new Meter(), 2000, (i) => (i % 10 < 10 * BAD_SHARE - 1 ? 40 : 16)) === 0);
ok('one bad run between good ones is let go', feed(new Meter(), WARM_UP + 4 * RUN, (i) => (i >= WARM_UP + RUN && i < WARM_UP + 2 * RUN ? 50 : 16)) === 0);
ok('frames made late by other work are not the picture’s fault', feed(new Meter(), 2000, () => 120, 1, () => 110) === 0);
ok('also when the browser reports that work a few frames late', feed(new Meter(), 2000, (i) => (i % 3 ? 16 : 120), 1, (i) => (i % 3 === 2 ? 110 : 0)) === 0);
ok('but a picture that takes the time itself is', feed(new Meter(), 2000, () => 120, 100, () => 110) > 0);
ok('a machine that slept is not a slow picture', feed(new Meter(), 2000, (i) => (i % 200 === 60 ? 3_600_000 : 16)) === 0);
ok('a picture at one frame a second goes within ten', feed(new Meter(), 100, () => 1000) <= 10 && feed(new Meter(), 100, () => 1000) > 0);
const m = new Meter();
ok('nothing is said about frame time before it is measured', m.times() === null);
feed(m, WARM_UP + 40, (i) => (i % 10 === 0 ? 20 : 10), 2);
ok('then the middle, the 95th percentile and the drawing time', m.times()!.medianMs === 10 && m.times()!.p95Ms === 20 && m.times()!.drawMs === 2);

// ---- the engine on a made-up page ----
function page() {
  let t = 0;
  let next: ((t: number) => void) | null = null;
  let hidden = false;
  const onHidden: (() => void)[] = [];
  const seen: ((s: boolean) => void)[] = [];
  const env: Env = {
    now: () => t,
    frame: (f) => {
      if (next) throw new Error('two clocks');
      next = f;
      return 1;
    },
    cancel: () => void (next = null),
    hidden: () => hidden,
    onHidden: (f) => (onHidden.push(f), () => undefined),
    watch: (_el, f) => (seen.push(f), () => undefined),
    busy: () => 0,
  };
  return {
    env,
    running: () => !!next,
    /** let `n` frames pass, `gap` ms apart; returns how many the page asked for */
    run: async (n: number, gap = 16) => {
      let k = 0;
      for (; k < n && next; k++) {
        const f = next;
        next = null;
        t += gap;
        f(t);
        await Promise.resolve();
        await new Promise((r) => setTimeout(r, 0));
      }
      return k;
    },
    hide: (h: boolean) => ((hidden = h), onHidden.forEach((f) => f())),
    see: (i: number, s: boolean) => seen[i](s),
  };
}
interface Fake extends Painter {
  level: Level;
  times: number[];
  gone: boolean;
  break: () => void;
}
const picture = (starts: Level[] = [...LEVELS]) => {
  const made: Fake[] = [];
  const said: [Level | null, Reason | null][] = [];
  let readied = 0;
  return {
    made,
    said,
    now: () => made[made.length - 1],
    readied: () => readied,
    options: {
      host: {} as HTMLElement,
      make: async (level: Level) => {
        if (!starts.includes(level)) return null;
        let onLost = () => {};
        const p: Fake = { level, times: [], gone: false, canvas: {} as HTMLCanvasElement, draw: (t) => void p.times.push(t), dispose: () => void (p.gone = true), onLost: (f) => void (onLost = f), break: () => onLost() };
        made.push(p);
        return p;
      },
      ready: () => void readied++,
      onLevel: (l: Level | null, w: Reason | null) => void said.push([l, w]),
    },
  };
};
const settle = () => new Promise((r) => setTimeout(r, 0));

{
  const pg = page();
  const e = new Engine(pg.env);
  const a = picture();
  const b = picture(['standard', 'light', 'still']);
  const sa = await e.stage(a.options);
  const sb = await e.stage(b.options);
  await pg.run(5);
  ok('each picture starts at the best level it can', a.now().level === 'full' && b.now().level === 'standard' && a.said[0].join() === 'full,' && b.said[0].join() === 'standard,');
  ok('one clock draws both at the same moment', a.now().times.slice(-3).join() === b.now().times.slice(-3).join() && a.now().times.length >= 3);
  pg.hide(true);
  ok('a hidden tab draws nothing', !pg.running());
  pg.hide(false);
  ok('and it goes on when it comes back', pg.running());
  pg.see(0, false);
  const n = a.now().times.length;
  await pg.run(4);
  ok('a picture off screen is not drawn, the other is', a.now().times.length === n && b.now().times.length > 4);
  pg.see(1, false);
  await pg.run(4);
  ok('with none on screen the clock stops', !pg.running());
  pg.see(0, true);
  ok('and starts when one is back', pg.running());
  sa.dispose();
  sb.dispose();
  await pg.run(4);
  ok('closing them stops it and frees both', !pg.running() && a.now().gone && b.now().gone);
}
{
  const pg = page();
  const e = new Engine(pg.env);
  e.hold('motion', 'still');
  const a = picture();
  const s = await e.stage(a.options);
  await pg.run(50);
  ok('still draws one frame, at the start of time, and stops', a.now().level === 'still' && a.now().times.join() === '0' && !pg.running() && a.said[0].join() === 'still,motion');
  s.redraw();
  await pg.run(50);
  ok('and one more when its facts change', a.now().times.length === 2 && !pg.running());
  e.hold('motion', null);
  await settle();
  ok('motion wanted again: back to full', a.now().level === 'full' && a.made[0].gone && pg.running());
}
{
  const pg = page();
  const e = new Engine(pg.env);
  const a = picture(['standard', 'light', 'still']);
  await e.stage(a.options);
  await pg.run(WARM_UP + 2 * RUN + 3, 50);
  ok('slow at WebGL goes to 2D, not to a level it was never on', a.now().level === 'light' && a.said.at(-1)!.join() === 'light,slow' && a.readied() === 2 && a.made[0].gone);
  await pg.run(WARM_UP + 2 * RUN + 3, 50);
  ok('slow there too: one still picture', a.now().level === 'still');
  await pg.run(300, 16);
  ok('it does not climb back by itself', a.now().level === 'still' && e.limit().why === 'slow');
  const b = picture();
  await e.stage(b.options);
  ok('a picture opened later starts where the machine settled', b.now().level === 'still');
}
{
  const pg = page();
  const e = new Engine(pg.env);
  const a = picture();
  const s = await e.stage(a.options);
  await pg.run(3);
  a.now().break();
  await settle();
  ok('a lost device starts again at the same level, with its data', a.made.length === 2 && a.now().level === 'full' && a.readied() === 2 && pg.running());
  a.made[0].break();
  await settle();
  ok('the old one cannot start it again', a.made.length === 2);
  a.now().break();
  await settle();
  ok('lost twice in a minute: one level down, and it says so', a.now().level === 'standard' && a.said.at(-1)!.join() === 'standard,lost' && s.level() === 'standard');
  a.now().draw = () => {
    throw new Error('draw');
  };
  const other = picture();
  await e.stage(other.options);
  await pg.run(3);
  ok('a picture that fails to draw goes down alone; the others keep moving', a.now().level === 'light' && other.now().level === 'full' && other.now().times.length > 1);
}
{
  const pg = page();
  const e = new Engine(pg.env);
  const a = picture();
  await e.stage(a.options);
  // the page keeps its pace; the card answers after `late` frames
  const answers: { at: number; f: () => void }[] = [];
  let late = 2;
  let n = 0;
  a.now().finished = () => new Promise<void>((r) => void answers.push({ at: n + late, f: r }));
  const go = async (frames: number) => {
    for (let i = 0; i < frames && a.now().level === 'full'; i++) {
      await pg.run(1, 16);
      n++;
      for (const x of answers.splice(0)) if (x.at <= n) x.f(); else answers.push(x);
      await settle();
    }
  };
  await go(WARM_UP + 3 * RUN);
  ok('a card that answers a frame or two late is keeping up', a.now().level === 'full');
  late = 10;
  const drawn = a.now().times.length;
  await go(20);
  ok('one that falls behind is sent no more frames until it answers', a.now().times.length - drawn < 18);
  await go(4 * RUN);
  ok('and is slow, even when the page is not', a.now().level === 'standard' && e.limit().why === 'slow');
}
{
  const pg = page();
  const e = new Engine(pg.env);
  const none = picture([]);
  const s = await e.stage(none.options);
  ok('where nothing starts it says so and runs no clock', s.level() === null && none.said.at(-1)!.join() === ',' && !pg.running());
  e.hold('battery', 'light');
  e.hold('slow', 'standard');
  ok('the lowest hold wins', e.limit().level === 'light' && e.limit().why === 'battery');
  e.hold('battery', null);
  ok('and the next one stands when it goes', e.limit().level === 'standard' && e.limit().why === 'slow');
}

done();
