// The detailed basemap files (#705): Natural Earth land, borders and lines at one scale, written by
// scripts/gen-basemap.mjs and read by src/kernel/basemapdata.ts. Layout, then gzipped:
//   "NEB1" | u32 meta length | meta JSON ({ source, scale, q, layers: [{ id, type: 'polygon' | 'line', count }] })
//   then for each layer in order, `count` geometries:
//     polygon: varint ring count, then each ring: varint point count, points
//     line:    varint point count, points
//   points: zigzag-delta varints of lon and lat in units of q degrees, the delta running on from the layer's
//   previous point (it starts at 0, 0 for each layer).
export const MAGIC = 'NEB1';

const zig = (n) => (n << 1) ^ (n >> 31);
function pushVar(out, n) {
  n >>>= 0;
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
}

/**
 * layers: [{ id, type: 'polygon', geoms: [lon, lat][][][] } | { id, type: 'line', geoms: [lon, lat][][] }];
 * q: the grid in degrees (0.001 is about 110 m). Returns raw (not gzipped) bytes.
 */
export function encodeBasemap(layers, meta, q) {
  const body = [];
  for (const l of layers) {
    let px = 0,
      py = 0;
    const pts = (line) => {
      pushVar(body, line.length);
      for (const [x, y] of line) {
        const a = Math.round(x / q),
          b = Math.round(y / q);
        pushVar(body, zig(a - px));
        pushVar(body, zig(b - py));
        px = a;
        py = b;
      }
    };
    for (const g of l.geoms) {
      if (l.type === 'polygon') {
        pushVar(body, g.length);
        for (const ring of g) pts(ring);
      } else pts(g);
    }
  }
  const head = new TextEncoder().encode(JSON.stringify({ ...meta, q, layers: layers.map((l) => ({ id: l.id, type: l.type, count: l.geoms.length })) }));
  const out = new Uint8Array(8 + head.length + body.length);
  for (let i = 0; i < 4; i++) out[i] = MAGIC.charCodeAt(i);
  new DataView(out.buffer).setUint32(4, head.length, true);
  out.set(head, 8);
  out.set(body, 8 + head.length);
  return out;
}
