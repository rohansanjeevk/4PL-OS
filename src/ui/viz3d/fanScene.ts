// The futures fan in 3D (#834): each of the twin's 5% futures as a ribbon from where the shipment stands now to its
// delivery (time across, delay against plan up, the futures fanned out in depth by their share), the 80% band as a
// veil, the median brighter, the late allowance as a red plane and the share delivered each day as bars on the floor.
// With a lever, the lever's fan in the second series colour and the fan as things stand faded behind it.
import type { Fan } from '@/kernel/futuresfan';
import { daysIn, fanSpan, shownPaths } from '@/kernel/futuresfan';
import { createStage, ribbon, type Stage } from './gl';
import type { Mount3D } from './VizFrame';

export interface FanData {
  ref: Fan;
  lever: Fan | null;
  colors: { s1: string; s2: string; red: string; muted: string; grid: string };
  /** dates and hours as the screen words them */
  fmt: { day: (t: number) => string; when: (t: number) => string };
  refLabel: string;
  leverLabel: string;
}

const D = 864e5;

export const mountFan: Mount3D<FanData> = async (el, data, o) => {
  const st: Stage = await createStage(el, { reduced: o.reduced, tilt: [0.26, -0.4], distance: 9.6 });
  const { THREE } = st;
  const layer = new THREE.Group();
  st.root.add(layer);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;font-size:11px;color:var(--muted)';
  el.appendChild(labels);
  let pickables: InstanceType<typeof THREE.Mesh>[] = [];
  let anchors: { el: HTMLDivElement; p: InstanceType<typeof THREE.Vector3>; w: number }[] = [];
  let grow: { mesh: InstanceType<typeof THREE.Object3D>; delay: number }[] = [];
  let dots: { mesh: InstanceType<typeof THREE.Mesh>; a: InstanceType<typeof THREE.Vector3>; b: InstanceType<typeof THREE.Vector3>; phase: number }[] = [];
  let tStart = 0;
  let first = true;

  const label = (text: string, p: InstanceType<typeof THREE.Vector3>, color?: string) => {
    const d = document.createElement('div');
    d.textContent = text;
    d.style.cssText = `position:absolute;white-space:nowrap;transform:translate(-50%,-120%);${color ? `color:${color};` : ''}`;
    labels.appendChild(d);
    anchors.push({ el: d, p, w: 0 });
  };
  const place = () => {
    const wide = labels.clientWidth;
    for (const a of anchors) {
      const s = st.toScreen(a.p);
      // a name near the edge slides in rather than being cut off by the frame
      a.w ||= a.el.offsetWidth;
      const half = Math.min(a.w, wide) / 2 + 4;
      a.el.style.left = `${Math.max(half, Math.min(wide - half, s.x))}px`;
      a.el.style.top = `${s.y}px`;
      a.el.style.display = s.visible ? '' : 'none';
    }
  };

  const build = (d: FanData) => {
    for (const c of [...layer.children]) {
      layer.remove(c);
      (c as InstanceType<typeof THREE.Mesh>).geometry?.dispose();
    }
    labels.replaceChildren();
    anchors = [];
    pickables = [];
    grow = [];
    dots = [];
    const fans = [d.ref, d.lever].filter((f): f is Fan => !!f);
    const span = fanSpan(...fans);
    const hs = fans.flatMap((f) => [f.startH, f.lateH, ...shownPaths(f).map((p) => p.delayH)]);
    const hmin = Math.min(0, ...hs),
      hmax = Math.max(...hs) + 4;
    const X = (t: number) => -4.2 + (8.4 * (t - span.from)) / Math.max(1, span.to - span.from);
    const Y = (h: number) => -1.9 + (4.2 * (h - hmin)) / Math.max(1, hmax - hmin);
    const Z = (q: number) => (q - 0.5) * 3;
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const floor = Y(hmin) - 0.02;

    // floor: a line a day, the planned delivery, now
    const pts: number[] = [];
    for (let t = Math.ceil(span.from / D) * D; t <= span.to; t += D) pts.push(X(t), floor, Z(0) - 1.2, X(t), floor, Z(1) + 0.3);
    pts.push(X(span.from), floor, Z(1) + 0.3, X(span.to), floor, Z(1) + 0.3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    layer.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: d.colors.grid, transparent: true, opacity: 0.9 })));
    const planned = new THREE.BufferGeometry();
    planned.setAttribute('position', new THREE.Float32BufferAttribute([X(d.ref.plannedEta), floor, 0, X(d.ref.plannedEta), Y(hmax), 0], 3));
    layer.add(new THREE.LineSegments(planned, new THREE.LineBasicMaterial({ color: d.colors.muted })));
    label(`planned ${d.fmt.day(d.ref.plannedEta)}`, V(X(d.ref.plannedEta), Y(hmax), 0));
    label('now', V(X(d.ref.now), floor, Z(1) + 0.3));

    // the late allowance: a red plane
    const lateY = Y(d.ref.lateH);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 3.0), new THREE.MeshBasicMaterial({ color: d.colors.red, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(0, lateY, -0.3);
    layer.add(plane);
    label(`late beyond ${Math.round(d.ref.lateH)} h`, V(4.2, lateY, -1.6), d.colors.red);

    const drawFan = (f: Fan, color: string, faded: boolean, name: string) => {
      const start = V(X(f.now), Y(f.startH), 0);
      const paths = shownPaths(f);
      const ends = paths.map((p) => V(X(p.at), Y(p.delayH), Z(p.q)));
      // the 80% band as a veil between the 10% and 90% paths
      const band: number[] = [];
      const i0 = paths.indexOf(f.lo),
        i1 = paths.indexOf(f.hi);
      for (let i = i0; i < i1; i++) band.push(start.x, start.y, start.z, ends[i].x, ends[i].y, ends[i].z, ends[i + 1].x, ends[i + 1].y, ends[i + 1].z);
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(band, 3));
      const veil = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: faded ? 0.05 : 0.16, side: THREE.DoubleSide, depthWrite: false }));
      layer.add(veil);
      paths.forEach((p, i) => {
        const med = p === f.median;
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: faded ? 0.18 : med ? 1 : p === f.lo || p === f.hi ? 0.75 : 0.42, side: THREE.DoubleSide, depthWrite: false });
        const r = ribbon(new THREE.Vector3(0, 0, 0), ends[i].clone().sub(start), med ? 0.075 : 0.035, mat);
        r.position.copy(start);
        r.userData.text = `${name}: ${Math.round(p.q * 100)}% of futures are delivered by ${d.fmt.when(p.at)}\n${p.delayH >= 0 ? `${Math.round(p.delayH)} h after` : `${Math.round(-p.delayH)} h before`} plan${p.late ? ', late' : ''}${med ? ' (median)' : ''}`;
        layer.add(r);
        pickables.push(r);
        grow.push({ mesh: r, delay: Math.abs(p.q - 0.5) * 0.5 });
        // the end of each future, a bead; travelling beads on the median and band edges
        const bead = new THREE.Mesh(new THREE.SphereGeometry(med ? 0.07 : 0.04, 10, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: faded ? 0.25 : 1 }));
        bead.position.copy(ends[i]);
        bead.userData.text = r.userData.text;
        layer.add(bead);
        pickables.push(bead);
        if (!faded && !st.reduced && i % 2 === 0) {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }));
          layer.add(dot);
          dots.push({ mesh: dot, a: start, b: ends[i], phase: (i * 0.137) % 1 });
        }
      });
      if (!faded) {
        label(`median ${d.fmt.day(f.median.at)}`, ends[paths.indexOf(f.median)].clone().add(V(0, 0.25, 0)), color);
        // the share delivered each day, as bars on the floor at the front
        const span1 = (span.to - span.from) / D;
        const bw = Math.max(0.08, (8.4 / Math.max(1, span1)) * 0.7);
        const inSpan = daysIn(f, span).days;
        const top = Math.max(0.05, ...inSpan.map((x) => x.share));
        for (const x of inSpan) {
          const hgt = Math.max(0.02, (x.share / top) * 2.2);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, hgt, 0.22), new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.85, roughness: 0.4 }));
          bar.position.set(X(Math.max(span.from, x.day) + D / 2), floor + hgt / 2, Z(0) - 0.9);
          bar.userData.text = `${name}: ${Math.round(x.share * 100)}% of futures delivered on ${d.fmt.day(x.day)}`;
          layer.add(bar);
          pickables.push(bar);
          grow.push({ mesh: bar, delay: 0.6 });
        }
      }
    };
    if (d.lever) {
      drawFan(d.ref, d.colors.s1, true, d.refLabel);
      drawFan(d.lever, d.colors.s2, false, d.leverLabel);
    } else drawFan(d.ref, d.colors.s1, false, d.refLabel);
    tStart = -1;
  };

  st.onFrame = (t) => {
    if (tStart < 0) tStart = t;
    const e = t - tStart;
    let moving = false;
    for (const g of grow) {
      const p = st.reduced ? 1 : !first ? Math.min(1, Math.max(0, (e - g.delay * 0.4) / 0.5)) : Math.min(1, Math.max(0, (e - g.delay) / 1.1));
      const k = 1 - Math.pow(1 - p, 3);
      g.mesh.scale.setScalar(Math.max(0.0001, k));
      if (p < 1) moving = true;
    }
    if (!moving) first = false;
    for (const x of dots) {
      const u = (e * 0.35 + x.phase) % 1;
      x.mesh.position.lerpVectors(x.a, x.b, u);
    }
    place();
    return moving || dots.length > 0;
  };
  // grow uses scale around each mesh's origin: ribbons start at the shipment's position, bars on the floor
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
      build(d);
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
export default mountFan;
