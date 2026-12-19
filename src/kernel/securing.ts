// Load securing against the CTU Code (#179): what each planned container or truck needs so that its goods
// neither slide nor tip, with the rule behind each line.
//
// Source: IMO/ILO/UNECE Code of Practice for Packing of Cargo Transport Units (CTU Code), 2014. Section
// numbers below are the Code's own; "annex 7" is "Packing and securing cargo into CTUs".
//
// Acceleration coefficients, CTU Code chapter 5, paragraph 5.3 (units of g). Each row pairs a horizontal
// coefficient with its own minimum vertical (downward) coefficient; they are never mixed across rows:
//
//   Road                      forward 0.8 with cz 1.0 · rearward 0.5 with cz 1.0 · sideways 0.5 with cz 1.0
//   Rail (combined transport) forward 0.5 with cz 1.0 · rearward 0.5 with cz 1.0 · sideways 0.5 with cz 1.0
//                             (the bracketed 1.0 / 0.7 values are shocks of 150 ms or less, for packaging
//                             design, and are not used for securing)
//   Sea area A (Hs ≤ 8 m)     longitudinal 0.3 with cz 0.5 · sideways 0.5 with cz 1.0
//   Sea area B (8–12 m)       longitudinal 0.3 with cz 0.3 · sideways 0.7 with cz 1.0
//   Sea area C (Hs > 12 m)    longitudinal 0.4 with cz 0.2 · sideways 0.8 with cz 1.0
//
// The cz values are already the net downward acceleration: the Code's worked example (annex 7, appendix 4,
// section 1) writes µ·m·(1 − 0.8)·g for sea area C, which is µ·m·0.2·g here. Friction is µ·cz·m·g
// (annex 7, 2.2.2).
//
// Which rows apply: the worst leg of the whole route governs, direction by direction (annex 7, 4.4.1). A sea
// lane with road legs at either end is therefore governed by road forward and by the sea leg sideways. Every
// ocean leg is taken as sea area C (unrestricted, 5.5): area A and B cover named seas and coastal voyages,
// and the route of a deep-sea service is not on file. The Code does not cover air cargo. No lane here goes
// by rail; the row is kept for when one does.
//
// The balance for a block of tightly stowed cargo (annex 7, 4.2.3 and 4.2.7):
//   c·m·g ≤ r·P·g + µ·cz·m·g + Fsec   [kN, m and P in tonnes]
// r is the wall resistance coefficient: a general purpose container's front wall and doors take 0.4 of the
// payload and each side wall 0.6 (6.2.4); a truck body whose walls are not rated counts as zero (4.2.7), and
// no truck here carries an EN 12642 rating. A wall counts only when the cargo is tight against it or the gap
// is filled: voids in any horizontal direction should add up to no more than 15 cm (2.3.6).
//
// What makes up Fsec:
// - Top-over lashings: per lashing µ·1.8·pre-tension (4.2.7). Pre-tension is the strap's labelled standard
//   tension, or else 10% of its breaking strength and no more than 10 kN (4.1.5). The strap here is a sample.
// - Lashing points: a lashing is no stronger than its weakest part (4.3.2.1). Container floor points are at
//   least 10 kN (6.2.5); most road vehicles have 20 kN points (6.6.8).
// - A fence of timber battens across a door-end gap: F = n·w²·h / (28·L) (appendix 4, section 1). Dunnage
//   bags are not used at the doorway (2.3.8).
// - A dunnage bag in a gap between packages (appendix 4, section 4): the cargo on the heavier side pushes
//   m·g·(c − µ·0.75·cz) when sliding or m·g·(c − bp/hp·cz) when tipping; the bag takes A·10·g·PB·SF with
//   A = (b − π·d/2)(h − π·d/2), SF 0.75 single use, 0.5 reusable. The bag here is a sample.
// Tipping: a column needs securing against tipping when c·d ≥ cz·b, d the height of its centre of gravity and
// b the horizontal distance from it to the tipping edge (4.3.1).
//
// Friction factors (annex 7, appendix 2), static, swept clean: sawn timber or wooden pallet on plywood 0.45;
// wooden pallet on shrink film 0.3; cardboard on cardboard 0.5; steel crate on plywood 0.45. A pair not in the
// table, or one that cannot be verified, is taken at 0.3. The floor material of a truck or container is not
// on file, so a package on the floor is taken at 0.3 unless the table gives less; where packages are stacked,
// the lowest factor between layers or on the floor governs (appendix 4, 4.2.5).
//
// Nothing here writes to the log. The loader's ticks are SECURING_TICKED events (kernel/orders.ts).
import type { CheckLevel, PackingPlan, Pack, Stack, UnitPlan } from './loading';
import { PACKAGING, DEFAULT_PACK } from './loading';
import type { Mode } from './types';
import { laneLegTemplates } from './lanes';

export const G = 9.81; // m/s², as in the Code

// ---------- acceleration coefficients (CTU Code 5.3) ----------
export type Transport = 'road' | 'rail' | 'sea A' | 'sea B' | 'sea C';
export interface Row {
  c: number; // horizontal coefficient, g
  cz: number; // minimum vertical down, g, paired with c
}
export interface Accel {
  forward: Row;
  rearward: Row;
  sideways: Row;
}
export const CTU_ACCEL: Record<Transport, Accel> = {
  road: { forward: { c: 0.8, cz: 1.0 }, rearward: { c: 0.5, cz: 1.0 }, sideways: { c: 0.5, cz: 1.0 } },
  rail: { forward: { c: 0.5, cz: 1.0 }, rearward: { c: 0.5, cz: 1.0 }, sideways: { c: 0.5, cz: 1.0 } },
  'sea A': { forward: { c: 0.3, cz: 0.5 }, rearward: { c: 0.3, cz: 0.5 }, sideways: { c: 0.5, cz: 1.0 } },
  'sea B': { forward: { c: 0.3, cz: 0.3 }, rearward: { c: 0.3, cz: 0.3 }, sideways: { c: 0.7, cz: 1.0 } },
  'sea C': { forward: { c: 0.4, cz: 0.2 }, rearward: { c: 0.4, cz: 0.2 }, sideways: { c: 0.8, cz: 1.0 } },
};
export const TRANSPORT_LABEL: Record<Transport, string> = { road: 'road', rail: 'rail', 'sea A': 'sea, area A', 'sea B': 'sea, area B', 'sea C': 'sea, area C (unrestricted)' };
export type Dir = 'forward' | 'rearward' | 'sideways';
export const DIRS: Dir[] = ['forward', 'rearward', 'sideways'];

/** The transports a route's legs put the cargo through. Ocean legs are taken as sea area C; air is not covered. */
export function transportsOf(modes: Mode[]): Transport[] {
  const out = new Set<Transport>();
  for (const m of modes) {
    if (m === 'road') out.add('road');
    else if (m === 'ocean') out.add('sea C');
  }
  return [...out];
}

// ---------- the Code's formulas ----------
/** External force, annex 7, 4.4.1: m·g·c, kN for m in tonnes. */
export const externalKn = (t: number, c: number) => t * G * c;
/** Friction, annex 7, 2.2.2: µ·cz·m·g, kN. */
export const frictionKn = (t: number, mu: number, cz: number) => mu * cz * t * G;
/** Resistance of a fence of timber battens, annex 7 appendix 4 section 1: n·w²·h / (28·L), w and h in cm, L in m. */
export const battenKn = (n: number, wCm: number, hCm: number, lM: number) => (n * wCm * wCm * hCm) / (28 * lM);
/** Tipping needs securing when c·d ≥ cz·b (annex 7, 4.3.1). */
export const tips = (c: number, cz: number, d: number, b: number) => c * d >= cz * b;
/** Force on a dunnage bag from the cargo on one side, annex 7 appendix 4, 4.2.1: the larger of sliding and tipping. */
export function bagLoadKn(t: number, row: Row, mu: number, bp: number, hp: number) {
  const slide = t * G * (row.c - mu * 0.75 * row.cz);
  const tip = t * G * (row.c - (bp / hp) * row.cz);
  return { slide, tip, kn: Math.max(0, slide, tip) };
}
/** Contact area of a dunnage bag in a gap d, appendix 4, 4.4.1: (b − π·d/2)(h − π·d/2). */
export const bagAreaM2 = (b: number, h: number, d: number) => Math.max(0, b - (Math.PI * d) / 2) * Math.max(0, h - (Math.PI * d) / 2);
/** What a dunnage bag takes, appendix 4, 4.3.1: A·10·g·PB·SF, kN. */
export const bagKn = (areaM2: number, burstBar: number, sf: number) => areaM2 * 10 * G * burstBar * sf;
/** Securing effect of one top-over lashing, annex 7, 4.2.7: µ·1.8·pre-tension. */
export const topOverKn = (mu: number, pretensionKn: number) => mu * 1.8 * pretensionKn;
/** Pre-tension for calculation when a strap carries no standard tension label, annex 7, 4.1.5. */
export const pretensionOf = (breakingKn: number, labelledKn?: number) => labelledKn ?? Math.min(10, 0.1 * breakingKn);

// ---------- friction (annex 7, appendix 2) ----------
/** Static friction factors from the Code's table, for the pairs used here. */
export const FRICTION = {
  timberOnPlywood: 0.45, // sawn timber/wooden pallet against fabric base laminate/plywood
  palletOnShrinkFilm: 0.3, // sawn timber/wooden pallet against shrink film
  cardboardOnCardboard: 0.5,
  steelCrateOnPlywood: 0.45,
  notInTable: 0.3, // a combination missing from the table or not verified
} as const;
/** Friction under a column: the floor (not on file, so 0.3) and, if stacked, the contact between layers. The lowest governs. */
export function frictionOf(pack: Pack, layers: number): { mu: number; why: string } {
  const floor = { mu: FRICTION.notInTable, why: 'floor material not on file, so 0.3 (annex 7, appendix 2)' };
  if (layers <= 1) return floor;
  const between =
    pack.kind === 'carton'
      ? { mu: FRICTION.cardboardOnCardboard, why: 'cardboard on cardboard 0.5' }
      : pack.kind === 'pallet' || pack.kind === 'drum pallet'
        ? { mu: FRICTION.palletOnShrinkFilm, why: 'wooden pallet on shrink film 0.3' }
        : { mu: FRICTION.notInTable, why: `${pack.kind} on ${pack.kind} not in the table, so 0.3` };
  return between.mu < floor.mu ? between : floor;
}

// ---------- sample securing gear (labelled as samples wherever shown) ----------
/** A reusable web lashing: breaking strength 50 kN (lashing capacity 25 kN at 50%, 2.4.2), no standard tension label. */
export const SAMPLE_STRAP = { breakingKn: 50, lcKn: 25, labelledStfKn: undefined as number | undefined };
/** A single-use dunnage bag, 0.9 × 1.8 m, bursting pressure 0.2 bar. Check the maker's rating before use. */
export const SAMPLE_BAG = { b: 0.9, h: 1.8, burstBar: 0.2, sf: 0.75, maxGapM: 0.3 };
/** Battens of 5 × 10 cm section, as in the Code's own example. */
export const SAMPLE_BATTEN = { wCm: 5, hCm: 10 };
/** Lashing point strength: container floor points at least 10 kN (6.2.5); most road vehicles 20 kN (6.6.8). */
export const POINT_KN = { ocean: 10, road: 20 } as const;
/** Wall resistance as a share of payload: container front and doors 0.4, sides 0.6 (6.2.4); unrated truck walls 0 (4.2.7). */
export const WALL_R = { ocean: { front: 0.4, door: 0.4, side: 0.6 }, road: { front: 0, door: 0, side: 0 } } as const;
/** Voids in any horizontal direction should add up to no more than this (annex 7, 2.3.6). */
export const VOID_LIMIT_M = 0.15;

// ---------- the plan ----------
export type LineKind = 'gap' | 'battens' | 'bag' | 'straps' | 'points' | 'tipping' | 'block';
export interface SecuringLine {
  key: string; // stable within a plan: unit, kind and where, for the loader's ticks
  kind: LineKind;
  level: CheckLevel;
  text: string; // what to do
  rule: string; // the rule behind it, with the Code's section
  kn?: number; // the force it has to take, kN
}
export interface DirBalance {
  dir: Dir;
  transport: Transport; // the row that governs
  row: Row;
  externalKn: number;
  frictionKn: number;
  wallKn: number;
  shortKn: number; // what is left for lashings or blocking, ≥ 0
}
export interface UnitSecuring {
  index: number;
  type: string;
  tonnes: number;
  mu: number; // the lowest friction under any column: governs the block
  muWhy: string;
  balance: DirBalance[];
  lines: SecuringLine[];
}
export interface SecuringPlan {
  covered: boolean; // false for air, LCL and loads with no units
  why?: string;
  transports: Transport[];
  units: UnitSecuring[];
  assumptions: string[];
}

const kn = (v: number) => `${v.toFixed(1)} kN`;
const m = (v: number) => `${v.toFixed(2)} m`;

/** The worst row for a direction across the route's transports: the one that leaves most force after friction. */
function governing(transports: Transport[], dir: Dir, t: number, mu: number): { transport: Transport; row: Row } {
  let best: { transport: Transport; row: Row; net: number } | null = null;
  for (const tr of transports) {
    const row = CTU_ACCEL[tr][dir];
    const net = externalKn(t, row.c) - frictionKn(t, mu, row.cz);
    if (!best || net > best.net + 1e-9) best = { transport: tr, row, net };
  }
  return best!;
}

interface RowGroup {
  x: number;
  depth: number;
  stacks: Stack[];
  used: number; // width used
}
/** Rows across the width, rebuilt from the plan: columns that start at the same distance from the front. */
function rowsOf(u: UnitPlan): RowGroup[] {
  const by = new Map<number, Stack[]>();
  for (const st of u.stacks) {
    const k = Math.round(st.x * 1000);
    by.set(k, [...(by.get(k) ?? []), st]);
  }
  return [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, stacks]) => ({ x: stacks[0].x, depth: Math.max(...stacks.map((s) => s.l)), stacks, used: stacks.reduce((a, s) => a + s.w, 0) }));
}

const packFor = (sku: string): Pack => PACKAGING[sku] ?? DEFAULT_PACK;

/** What one unit needs. */
export function secureUnit(u: UnitPlan, transports: Transport[], packs?: Record<string, Pack>): UnitSecuring {
  const s = u.spec;
  const mode = s.mode === 'ocean' ? 'ocean' : 'road';
  const t = u.kg / 1000;
  const P = s.payloadKg / 1000;
  const lines: SecuringLine[] = [];
  const key = (k: string) => `u${u.index}:${k}`;
  const rows = rowsOf(u);

  // friction: the lowest under any column governs the block (appendix 4, 4.2.5)
  let mu: number = FRICTION.notInTable;
  let muWhy = 'floor material not on file, so 0.3 (annex 7, appendix 2)';
  for (const st of u.stacks) {
    const f = frictionOf(packs?.[st.sku] ?? packFor(st.sku), st.layers);
    if (f.mu < mu) {
      mu = f.mu;
      muWhy = f.why;
    }
  }

  // gaps along the length: in front of the first row and behind the last
  const front = rows.length ? rows[0].x : 0;
  const door = s.l - u.floorM;
  const frontGap = front > VOID_LIMIT_M;
  const doorGap = door > VOID_LIMIT_M;
  const endName = s.mode === 'ocean' ? 'doors' : 'tail';
  const wallName = s.mode === 'ocean' ? 'front wall' : 'headboard';
  if (frontGap)
    lines.push({ key: key('gap:front'), kind: 'gap', level: 'warn', text: `Fill the ${m(front)} gap between the ${wallName} and the first row with timber bracing or empty pallets stood on end`, rule: 'Voids in any horizontal direction should add up to no more than 15 cm, and a wall holds the cargo only if the cargo bears on it (annex 7, 2.3.6 and 4.2.3)' });

  // sideways gaps, row by row
  const sideRows = rows.filter((r) => s.w - r.used > VOID_LIMIT_M);

  // balance per direction
  const wallR = WALL_R[mode];
  const balance: DirBalance[] = DIRS.map((dir) => {
    const g = governing(transports, dir, t, mu);
    const ext = externalKn(t, g.row.c);
    const fr = frictionKn(t, mu, g.row.cz);
    // the wall counts only if the cargo bears on it: the front gap is filled (a line above says so), the door end
    // has no gap, and across the width the rows are tight or their gaps are filled (a line below says so)
    const r = dir === 'forward' ? wallR.front : dir === 'rearward' ? (doorGap ? 0 : wallR.door) : wallR.side;
    const wall = r * P * G;
    return { dir, transport: g.transport, row: g.row, externalKn: ext, frictionKn: fr, wallKn: wall, shortKn: Math.max(0, ext - fr - wall) };
  });
  const bal = (d: Dir) => balance.find((b) => b.dir === d)!;

  // door end: a fence of battens if there is a gap (dunnage bags are not used at the doorway, 2.3.8)
  // a truck's sides are not rated, so a fence braced against them holds nothing: the straps below take it
  if (doorGap && t > 0 && mode === 'ocean') {
    const b = bal('rearward');
    const need = Math.max(0, b.externalKn - b.frictionKn);
    const per = battenKn(1, SAMPLE_BATTEN.wCm, SAMPLE_BATTEN.hCm, s.w);
    const n = Math.max(2, Math.ceil(need / per - 1e-9));
    // the fence stands in for the doors: it takes the rearward force
    b.wallKn = n * per;
    b.shortKn = Math.max(0, b.externalKn - b.frictionKn - b.wallKn);
    lines.push({
      key: key('battens:door'),
      kind: 'battens',
      level: 'warn',
      kn: need,
      text: `Fence the ${m(door)} gap at the ${endName}: ${n} battens of ${SAMPLE_BATTEN.wCm} × ${SAMPLE_BATTEN.hCm} cm across the ${m(s.w)} width, taking ${kn(n * per)} against ${kn(need)} pushing ${b.dir} (${TRANSPORT_LABEL[b.transport]}, ${b.row.c} g)`,
      rule: `Force ${b.row.c} × ${t.toFixed(2)} t × 9.81 less friction ${mu} × ${b.row.cz} × ${t.toFixed(2)} t × 9.81; battens take n·w²·h/(28·L) (annex 7, appendix 4, section 1). No dunnage bags at the doorway (2.3.8)`,
    });
  }

  // sideways gaps: a dunnage bag in the centre gap of each row that has one
  for (const r of sideRows) {
    const gap = s.w - r.used;
    const rowT = r.stacks.reduce((a, st) => a + st.kg, 0) / 1000;
    const side = bal('sideways');
    // packages stowed tight to each wall leave the gap in the middle (2.3.1): the heavier half pushes on the bag
    const half = rowT / 2;
    const hp = Math.max(...r.stacks.map((st) => st.h));
    const hLow = Math.min(...r.stacks.map((st) => st.h));
    const bp = r.used / 2;
    const load = bagLoadKn(half, side.row, mu, bp, hp);
    const at = `row at ${m(r.x)} from the front`;
    if (gap > SAMPLE_BAG.maxGapM) {
      lines.push({ key: key(`gap:row${Math.round(r.x * 100)}`), kind: 'gap', level: 'warn', kn: load.kn, text: `${at}: ${m(gap)} spare across the width. Stow the packages tight to both walls and fill the middle with empty pallets or timber, braced to take ${kn(load.kn)}`, rule: `The sum of voids across should be no more than 15 cm (annex 7, 2.3.6); keep the gap in the middle (2.3.1). Wider than the sample bag fills (${SAMPLE_BAG.maxGapM} m)` });
      continue;
    }
    const area = bagAreaM2(Math.min(SAMPLE_BAG.b, r.depth), Math.min(SAMPLE_BAG.h, hLow), gap);
    const takes = bagKn(area, SAMPLE_BAG.burstBar, SAMPLE_BAG.sf);
    const okBag = takes >= load.kn;
    lines.push({
      key: key(`bag:row${Math.round(r.x * 100)}`),
      kind: 'bag',
      level: okBag ? 'ok' : 'stop',
      kn: load.kn,
      text: `${at}: stow tight to both walls and fill the ${m(gap)} middle gap with a dunnage bag. The cargo on one side pushes ${kn(load.kn)} (${load.tip > load.slide ? 'tipping' : 'sliding'}, ${TRANSPORT_LABEL[side.transport]}, ${side.row.c} g); the sample bag takes ${kn(takes)}${okBag ? '' : ': use a bag with a higher bursting pressure or block with timber'}`,
      rule: `Sliding m·g·(c − µ·0.75·cz), tipping m·g·(c − bp/hp·cz); the bag takes A·10·g·PB·SF with A = (b − π·d/2)(h − π·d/2) (annex 7, appendix 4, section 4)`,
    });
  }

  // what is left for lashings: a truck's unrated walls take nothing (4.2.7)
  const pre = pretensionOf(SAMPLE_STRAP.breakingKn, SAMPLE_STRAP.labelledStfKn);
  const per = topOverKn(mu, pre);
  const short = DIRS.map((d) => bal(d)).filter((b) => b.shortKn > 0.05);
  // the forward and rearward shortfalls are not taken at once: the larger one sets the straps against sliding along
  const worst = short.length ? short.reduce((a, b) => (b.shortKn > a.shortKn ? b : a)) : null;
  let straps = 0;
  if (worst) {
    straps = Math.ceil(worst.shortKn / per - 1e-9);
    const where = worst.dir === 'forward' ? `the ${wallName}` : worst.dir === 'rearward' ? `the ${endName}` : 'the side walls';
    lines.push({
      key: key('straps'),
      kind: 'straps',
      level: 'warn',
      kn: worst.shortKn,
      text: `${kn(worst.shortKn)} is not held by friction${mode === 'ocean' ? ' and the walls' : ''} ${worst.dir} (${TRANSPORT_LABEL[worst.transport]}, ${worst.row.c} g). Use ${straps} top-over strap${straps === 1 ? '' : 's'}, each adding ${kn(per)}, or block against ${where} if it is rated for ${kn(worst.shortKn)}`,
      rule: `${worst.row.c} × m·g ≤ r·P·g + µ·${worst.row.cz}·m·g + Fsec (annex 7, 4.2.3 and 4.2.7); each top-over strap adds µ·1.8·pre-tension, with pre-tension ${pre} kN (10% of the sample strap's ${SAMPLE_STRAP.breakingKn} kN breaking strength, 4.1.5)${mode === 'road' ? '; truck walls not rated count as zero (4.2.7)' : ''}`,
    });
    for (const b of short.filter((x) => x !== worst))
      lines.push({ key: key(`short:${b.dir}`), kind: 'block', level: 'warn', kn: b.shortKn, text: `Also ${kn(b.shortKn)} ${b.dir} (${TRANSPORT_LABEL[b.transport]}, ${b.row.c} g): covered by the same straps if they number at least ${Math.ceil(b.shortKn / per - 1e-9)}`, rule: 'Each direction is secured on its own (CTU Code 5.3)' });
  } else if (mode === 'road' && t > 0) {
    straps = Math.max(1, rows.length);
    lines.push({ key: key('straps'), kind: 'straps', level: 'ok', text: `Friction holds the cargo, but put ${straps} top-over strap${straps === 1 ? '' : 's'} over it, one per row, against shocks and vibration`, rule: 'Weight and friction alone do not stop cargo moving under vibration (CTU Code 5.4; annex 7, 4.2.8). One per row is our rule, not the Code’s' });
  }
  if (straps > 0) {
    const cap = POINT_KN[mode];
    lines.push({ key: key('points'), kind: 'points', level: pre <= cap ? 'ok' : 'stop', text: `${straps * 2} lashing points, two per strap, each taking the ${pre} kN pre-tension against ${cap} kN for a point`, rule: mode === 'ocean' ? 'Container floor points are at least 10 kN (6.2.5); a lashing is no stronger than its weakest part (4.3.2.1)' : 'Most road vehicles have 20 kN points (6.6.8); a lashing is no stronger than its weakest part (4.3.2.1)' });
  }

  // tipping, per SKU: the worst column of each, against every row of every transport on the route (the row that
  // governs sliding need not govern tipping: at sea the low cz makes tipping lengthwise likelier than on the road)
  const tipping: string[] = [];
  const seen = new Set<string>();
  for (const st of [...u.stacks].sort((a, b) => b.h / Math.min(b.w, b.l) - a.h / Math.min(a.w, a.l))) {
    if (seen.has(st.sku)) continue;
    seen.add(st.sku);
    const d = st.h / 2;
    const found: string[] = [];
    let lengthwise = false;
    for (const [dir, b] of [
      ['sideways', st.w / 2],
      ['forward', st.l / 2],
      ['rearward', st.l / 2],
    ] as const) {
      const hit = transports.map((tr) => ({ tr, row: CTU_ACCEL[tr][dir] })).filter((x) => tips(x.row.c, x.row.cz, d, b));
      if (!hit.length) continue;
      const w = hit.reduce((a, x) => (x.row.c / x.row.cz > a.row.c / a.row.cz ? x : a));
      if (dir === 'rearward' && lengthwise) continue;
      if (dir !== 'sideways') lengthwise = true;
      found.push(`${dir === 'sideways' ? 'sideways' : 'lengthwise'} (${TRANSPORT_LABEL[w.tr]}, ${w.row.c} g with ${w.row.cz} g down)`);
    }
    if (found.length) tipping.push(`${st.sku} (${m(st.h)} high on ${m(st.w)} × ${m(st.l)}) ${found.join(' and ')}`);
  }
  if (tipping.length)
    lines.push({ key: key('tipping'), kind: 'tipping', level: 'warn', text: `Columns that would tip on their own: ${tipping.join('; ')}. Stow them tight against their neighbours and the walls with no gaps, or lash them`, rule: 'Securing against tipping is needed when c·d ≥ cz·b, d the height of the centre of gravity (half the column) and b its distance to the tipping edge (half the footprint) (annex 7, 4.3.1)' });

  return { index: u.index, type: s.type, tonnes: t, mu, muWhy, balance, lines };
}

/** The modes of a lane's legs, in order. */
export const laneModes = (laneId: string): Mode[] => laneLegTemplates(laneId).map((l) => l.mode);

/** What securing each unit of a packing plan needs on the route given by the legs' modes. */
export function planSecuring(plan: PackingPlan, modes: Mode[]): SecuringPlan {
  const transports = transportsOf(modes.filter((x) => x !== 'air' && x !== 'warehouse'));
  if (plan.mode === 'air') return { covered: false, why: 'Air cargo is not covered by the CTU Code; the airline builds and secures its own pallets.', transports: [], units: [], assumptions: [] };
  if (!plan.units.length) return { covered: false, why: plan.type === 'LCL' ? 'LCL is packed and secured by the consolidator.' : 'No packing plan to secure.', transports, units: [], assumptions: [] };
  if (!transports.length) transports.push(plan.mode === 'ocean' ? 'sea C' : 'road');
  const units = plan.units.map((u) => secureUnit(u, transports, plan.packs));
  const assumptions = [
    transports.includes('sea C') ? 'Sea legs are taken as sea area C (unrestricted): the route of the service is not on file (CTU Code 5.5).' : '',
    'Floor material not on file: friction on the floor is taken as 0.3 (annex 7, appendix 2).',
    plan.mode === 'road' ? 'Truck walls carry no rating, so they count for nothing (annex 7, 4.2.7). A body rated to EN 12642 would hold more.' : 'Container walls as for a general purpose container: front and doors 0.4 of the payload, sides 0.6 (6.2.4).',
    `Sample straps: ${SAMPLE_STRAP.breakingKn} kN breaking strength, no tension label. Sample dunnage bag: ${SAMPLE_BAG.b} × ${SAMPLE_BAG.h} m, bursting at ${SAMPLE_BAG.burstBar} bar, single use. Battens ${SAMPLE_BATTEN.wCm} × ${SAMPLE_BATTEN.hCm} cm. Use the ratings of the gear actually on hand.`,
    plan.assumedSkus.length ? `No package size on file for ${plan.assumedSkus.join(', ')}: packed on a guess (its type of goods or a standard pallet), so its lines rest on that.` : '',
    'Package weights are the order lines’ weight shared equally; centres of gravity are taken at the middle of each column.',
  ].filter(Boolean);
  return { covered: true, transports, units, assumptions };
}
