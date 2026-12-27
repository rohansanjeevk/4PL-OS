// The by-hand check of the graphics engine (#1415) on a real machine. scripts/graphics-check.mjs makes it one file that
// opens in any browser. It draws the process flows' own particles through the app's own engine, times each level, and
// has a button for each thing only a person can judge. Nothing is sent anywhere: the result is text to copy.
import { Engine, type Stage } from '@/ui/engine/engine';
import { cardLag, LEVEL_TEXT, Meter, REASON_TEXT, type Level } from '@/ui/engine/levels';
import { engine } from '@/ui/engine/page';
import { particlePainter, type ParticleView, type Rgba } from '@/ui/viz/particles';
import { PARTICLE_STRIDE } from '@/kernel/processflow';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const host = $('stage');
const COLORS: Rgba[] = [[0.35, 0.55, 0.95, 0.9], [0.95, 0.65, 0.15, 1], [0.9, 0.25, 0.25, 1], [0.6, 0.6, 0.6, 0.6]];
const COUNTS = [500, 10_000, 50_000];
const SECONDS = Number(new URLSearchParams(location.search).get('seconds')) || 5;

/** `n` particles spread over the stage; one in twelve flows across it. The same every time. */
function field(n: number, w: number, h: number): Float32Array {
  const out = new Float32Array(n * PARTICLE_STRIDE);
  let a = 7;
  const r = () => (a = (a * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const flow = i % 12 === 0;
    const y = r() * h;
    out.set(flow ? [0, y, w, r() * h, 2.4, 3, r(), 0.1 + r() * 0.1] : [r() * w, y, 3 + r() * 4, 3 + r() * 3, 4 + r() * 2, i % 40 === 1 ? 2 : i % 15 === 1 ? 1 : 0, r(), 0.25 + r() * 0.5], i * PARTICLE_STRIDE);
  }
  return out;
}
const place = (v: ParticleView, n: number) => {
  v.resize(host.clientWidth, host.clientHeight, Math.min(2, devicePixelRatio || 1));
  v.colors(COLORS);
  v.set(field(n, host.clientWidth, host.clientHeight));
};
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const f1 = (x: number) => x.toFixed(1);

interface Row {
  level: Level;
  n: number;
  text: string;
}
const rows: Row[] = [];
const say = (t: string) => ($('now').textContent = t);
function report() {
  const head = `Pixel ratio ${devicePixelRatio}. Screen ${screen.width} × ${screen.height}. Empty page: ${empty}. ${navigator.userAgent}`;
  $('out').textContent = [head, ...rows.map((r) => `${LEVEL_TEXT[r.level]}, ${r.n.toLocaleString('en-IN')} dots: ${r.text}`), ...notes].join('\n');
}
let empty = 'not timed';
const notes: string[] = [];

/** One level and count, with the engine's own meter but no lowering, so a slow level is timed and not left. */
async function time(level: Level, n: number): Promise<string> {
  const v = await particlePainter(host, level).catch(() => null);
  if (!v) return 'does not start here';
  try {
    place(v, n);
    const m = new Meter();
    const gaps: number[] = [];
    const draws: number[] = [];
    const card: number[] = [];
    let asked: number | null = null;
    let last = await frame();
    const t0 = last;
    let fell = 0;
    while (last - t0 < SECONDS * 1000) {
      const t = await frame();
      const a = performance.now();
      // as the engine does: no new frame for a card still busy with an old one
      const wait = asked == null ? 0 : a - asked;
      if (wait <= 100) v.draw((t - t0) / 1000);
      const d = performance.now() - a;
      if (m.push(Math.max(t - last, cardLag(Math.max(card[card.length - 1] ?? 0, wait))), d) && !fell) fell = t - t0;
      if (v.finished && asked == null) {
        asked = a;
        void v.finished().then(() => ((asked = null), card.push(performance.now() - a)));
      }
      gaps.push(t - last);
      draws.push(d);
      last = t;
    }
    const at = (xs: number[], p: number) => [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
    return `${gaps.length} frames in ${f1((last - t0) / 1000)} s; ${f1(at(gaps, 0.5))} ms a frame (middle), ${f1(at(gaps, 0.95))} ms (95th percentile), ${f1(at(draws, 0.5))} ms of it drawing on the main thread${v.finished ? (card.length ? `; ${f1(at(card, 0.5))} ms until the graphics card was done (middle of ${card.length})` : '; the graphics card never caught up') : ''}${fell ? `; the engine would go one level down after ${f1(fell / 1000)} s` : ''}`;
  } finally {
    v.dispose();
  }
}

let live: Stage<ParticleView> | null = null;
/** The engine as the app runs it, with 10,000 dots, on the page's one clock. */
async function start(e: Engine = engine()) {
  live?.dispose();
  live = await e.stage<ParticleView>({
    host,
    make: (l) => particlePainter(host, l),
    ready: (v) => place(v, 10_000),
    onLevel: (l, why) => {
      say(l ? `Running: ${LEVEL_TEXT[l]}${why ? ` (${REASON_TEXT[why]})` : ''}` : 'Nothing starts here.');
      notes.push(`Engine at ${new Date().toLocaleTimeString('en-GB')}: ${l ?? 'nothing'}${why ? `, ${why}` : ''}`);
      report();
    },
  });
}

$('time').onclick = async () => {
  live?.dispose();
  live = null;
  rows.length = 0;
  say('Timing the empty page…');
  const m = new Meter();
  let last = await frame();
  for (let i = 0; i < 120; i++) {
    const t = await frame();
    m.push(t - last, 0);
    last = t;
  }
  empty = `${f1(m.times()!.medianMs)} ms a frame`;
  for (const level of ['full', 'standard', 'light'] as const)
    for (const n of COUNTS) {
      say(`Timing ${LEVEL_TEXT[level]}, ${n.toLocaleString('en-IN')} dots…`);
      rows.push({ level, n, text: await time(level, n) });
      report();
      await wait(200);
    }
  $('out').dataset.done = 'yes';
  await start();
};
$('lose').onclick = () => {
  const p = live?.painter();
  notes.push(p?.lose ? 'Graphics device taken away.' : 'This level has no graphics device to lose.');
  p?.lose?.();
  report();
};
$('click').onclick = () => {
  const t = performance.now();
  requestAnimationFrame(() => {
    notes.push(`Click answered in ${f1(performance.now() - t)} ms.`);
    report();
  });
};
$('copy').onclick = () => void navigator.clipboard?.writeText($('out').textContent ?? '');
void start();
