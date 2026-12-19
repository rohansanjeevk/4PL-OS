// The road network file (#458): a junction-and-edge graph of India's main roads from OpenStreetMap, written by
// scripts/gen-roads.mjs and read by src/kernel/roads.ts. Layout, then gzipped:
//   "RDS1" | u32 meta length | meta JSON (source, date, licence, classes, counts)
//   varint node count | nodes: zigzag-delta varints of lat and lon in 1e-5 degrees, in the order written
//   varint edge count | edges sorted by u: varint (u - previous u) | zigzag varint (v - u) | varint metres / 10 | u8 class
// Edges are stored once and used both ways.
export const MAGIC = 'RDS1';
export const CLASSES = ['motorway', 'trunk', 'primary', 'secondary'];

const zig = (n) => (n << 1) ^ (n >> 31);
function pushVar(out, n) {
  n >>>= 0;
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
}

/** nodes: [lat, lon][] in degrees; edges: [u, v, metres, classIndex][]; meta: any JSON. Returns raw (not gzipped) bytes. */
export function encodeRoads(nodes, edges, meta) {
  const out = [];
  for (const c of MAGIC) out.push(c.charCodeAt(0));
  const m = new TextEncoder().encode(JSON.stringify(meta));
  out.push(m.length & 255, (m.length >> 8) & 255, (m.length >> 16) & 255, (m.length >>> 24) & 255);
  for (const b of m) out.push(b);
  pushVar(out, nodes.length);
  let pa = 0,
    po = 0;
  for (const [la, lo] of nodes) {
    const a = Math.round(la * 1e5),
      o = Math.round(lo * 1e5);
    pushVar(out, zig(a - pa));
    pushVar(out, zig(o - po));
    pa = a;
    po = o;
  }
  const es = edges.map(([u, v, mtr, c]) => (u <= v ? [u, v, mtr, c] : [v, u, mtr, c])).sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  pushVar(out, es.length);
  let pu = 0;
  for (const [u, v, mtr, c] of es) {
    pushVar(out, u - pu);
    pushVar(out, zig(v - u));
    pushVar(out, Math.max(1, Math.round(mtr / 10)));
    out.push(c & 255);
    pu = u;
  }
  return new Uint8Array(out);
}
