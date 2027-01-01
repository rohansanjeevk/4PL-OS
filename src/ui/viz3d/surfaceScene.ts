// The supply plan surface in 3D (#834): a tile per site and period coloured by load (required against capacity on
// record, one hue light to dark), and each gap raised as a red peak, its height the units short at the middle of the
// demand range, with a faint taller peak to the top of the range. Hover a tile or peak for the figures and options.
import type { ColourBy, Surface, SurfaceCell } from '@/kernel/gapsurface';
import { stepOf } from '@/kernel/gapsurface';
import { createStage, type Stage } from './gl';
import type { Mount3D } from './VizFrame';

export interface SurfaceData {
  s: Surface;
  by: ColourBy;
  colors: { q: string[]; none: string; red: string; line: string };
  siteName: (id: string) => string;
  period: (p: string) => string;
  /** the words for one cell, as the screen writes them */
  describe: (c: SurfaceCell) => string;
}

export const mountSurface: Mount3D<SurfaceData> = async (el, data, o) => {
  const st: Stage = await createStage(el, { reduced: o.reduced, tilt: [0.7, -0.28], distance: 9.6 });
  const { THREE } = st;
  const layer = new THREE.Group();
  st.root.add(layer);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;font-size:11px;color:var(--muted)';
  el.appendChild(labels);
  let pickables: InstanceType<typeof THREE.Mesh>[] = [];
  let anchors: { el: HTMLDivElement; p: InstanceType<typeof THREE.Vector3>; w: number; end: boolean }[] = [];
  let peaks: { m: InstanceType<typeof THREE.Mesh>; delay: number }[] = [];
  let tStart = -1;
  let cur = data;

  const build = (d: SurfaceData) => {
    for (const ch of [...layer.children]) {
      layer.remove(ch);
      (ch as InstanceType<typeof THREE.Mesh>).geometry?.dispose();
    }
    labels.replaceChildren();
    pickables = [];
    anchors = [];
    peaks = [];
    const { s } = d;
    const np = Math.max(1, s.periods.length),
      ns = Math.max(1, s.sites.length);
    const W = 8.4,
      Dd = Math.min(5, 1.3 * ns);
    const cw = W / np,
      cd = Dd / ns;
    const X = (j: number) => -W / 2 + cw * (j + 0.5);
    const Z = (i: number) => -Dd / 2 + cd * (i + 0.5);
    const hScale = 2.6 / Math.max(1, s.maxGap);
    s.cells.forEach((row, i) =>
      row.forEach((c, j) => {
        const step = stepOf(c, s, d.by);
        const tile = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.94, 0.06, cd * 0.9), new THREE.MeshStandardMaterial({ color: step < 0 ? d.colors.none : d.colors.q[step], roughness: 0.6 }));
        tile.position.set(X(j), 0, Z(i));
        tile.userData.text = d.describe(c);
        layer.add(tile);
        pickables.push(tile);
        if (c.gapHi > 0) {
          const r = Math.min(cw, cd) * 0.42;
          if (c.gapHi > c.gap) {
            const hi = new THREE.Mesh(new THREE.ConeGeometry(r, c.gapHi * hScale, 4, 1, true), new THREE.MeshBasicMaterial({ color: d.colors.red, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
            hi.rotation.y = Math.PI / 4;
            hi.position.set(X(j), 0.03 + (c.gapHi * hScale) / 2, Z(i));
            layer.add(hi);
            peaks.push({ m: hi, delay: j * 0.03 + 0.3 });
          }
          if (c.gap > 0) {
            const h = c.gap * hScale;
            const pk = new THREE.Mesh(new THREE.ConeGeometry(r * 0.8, h, 4), new THREE.MeshStandardMaterial({ color: d.colors.red, roughness: 0.3, metalness: 0.15, emissive: d.colors.red, emissiveIntensity: 0.2 }));
            pk.rotation.y = Math.PI / 4;
            pk.position.set(X(j), 0.03 + h / 2, Z(i));
            pk.userData.text = d.describe(c);
            layer.add(pk);
            pickables.push(pk);
            peaks.push({ m: pk, delay: j * 0.03 });
          }
        }
      }),
    );
    const label = (text: string, p: InstanceType<typeof THREE.Vector3>, anchor: string) => {
      const div = document.createElement('div');
      div.textContent = text;
      div.style.cssText = `position:absolute;white-space:nowrap;transform:${anchor}`;
      labels.appendChild(div);
      anchors.push({ el: div, p, w: 0, end: anchor.startsWith('translate(-100%') });
    };
    s.sites.forEach((site, i) => label(d.siteName(site), new THREE.Vector3(-W / 2 - 0.15, 0, Z(i)), 'translate(-100%,-50%)'));
    const every = Math.max(1, Math.ceil(np / 8));
    s.periods.forEach((p, j) => {
      if (j % every === 0) label(d.period(p), new THREE.Vector3(X(j), 0, Dd / 2 + 0.35), 'translate(-50%,0)');
    });
    tStart = -1;
  };

  st.onFrame = (t) => {
    if (tStart < 0) tStart = t;
    const e = t - tStart;
    let moving = false;
    for (const p of peaks) {
      const u = st.reduced ? 1 : Math.min(1, Math.max(0, (e - p.delay) / 0.7));
      const k = 1 - Math.pow(1 - u, 3);
      p.m.scale.set(1, Math.max(0.001, k), 1);
      // keep the base on the tile while it grows
      const full = (p.m.geometry as InstanceType<typeof THREE.ConeGeometry>).parameters.height;
      p.m.position.y = 0.03 + (full * k) / 2;
      if (u < 1) moving = true;
    }
    const wide = labels.clientWidth;
    for (const a of anchors) {
      const s = st.toScreen(a.p);
      // a name near the edge slides in rather than being cut off by the frame
      a.w ||= a.el.offsetWidth;
      const before = a.end ? a.w : a.w / 2;
      a.el.style.left = `${Math.max(before + 4, Math.min(wide - (a.w - before) - 4, s.x))}px`;
      a.el.style.top = `${s.y}px`;
      a.el.style.display = s.visible ? '' : 'none';
    }
    return moving;
  };
  build(data);
  st.draw();

  const hover = (e: PointerEvent) => {
    const hit = st.pick(e, pickables);
    if (!hit) return o.onHover(null);
    const r = st.canvas.getBoundingClientRect();
    o.onHover({ x: Math.min(e.clientX - r.left, r.width - 290), y: e.clientY - r.top, text: String(hit.object.userData.text ?? '') });
  };
  const leave = () => o.onHover(null);
  st.canvas.addEventListener('pointermove', hover);
  st.canvas.addEventListener('pointerleave', leave);
  return {
    kind: st.kind,
    update(d) {
      if (d.s !== cur.s || d.by !== cur.by || d.colors !== cur.colors) build(d);
      cur = d;
      st.draw();
    },
    dispose() {
      st.canvas.removeEventListener('pointermove', hover);
      st.canvas.removeEventListener('pointerleave', leave);
      labels.remove();
      st.dispose();
    },
  };
};
