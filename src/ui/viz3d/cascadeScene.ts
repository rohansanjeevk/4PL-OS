// The risk cascade in 3D (#834): the lost node at the centre, the sites, carriers and lanes that share its shipments
// on a ring around it, the clients of those shipments on an outer ring, each coloured by its state on the day the
// scrubber shows (status colours: red lost or run out, amber drawing on cover or recovering, green back to normal).
// A ring spreads from the centre as the days pass, reaching the outer ring at recovery.
import { placeAround, type Box } from './names';
import { statusAt, STATUS_LABEL, type Cascade, type CascadeNode, type NodeStatus } from '@/kernel/cascade';
import { createStage, type Stage } from './gl';
import type { Mount3D } from './VizFrame';

export interface CascadeData {
  c: Cascade;
  day: number;
  names: Record<string, string>;
  /** the nodes that can be made the one lost */
  canPick: Set<string>;
  colors: { red: string; amber: string; ok: string; line: string; muted: string; ink: string };
}

const tone = (s: NodeStatus, col: CascadeData['colors']) => (s === 'lost' || s === 'out' ? col.red : s === 'recovered' ? col.ok : s === 'unknown' ? col.muted : col.amber);

export function layout(c: Cascade): Map<string, [number, number, number]> {
  const pos = new Map<string, [number, number, number]>();
  pos.set(c.failed.key, [0, 0.7, 0]);
  const hop1 = c.nodes.filter((n) => n.hop === 1);
  const hop2 = c.nodes.filter((n) => n.hop === 2);
  hop1.forEach((n, i) => {
    const a = (i / Math.max(1, hop1.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4]);
  });
  hop2.forEach((n, i) => {
    const a = ((i + 0.5) / Math.max(1, hop2.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 4.1, -0.6, Math.sin(a) * 4.1]);
  });
  return pos;
}

export const mountCascade: Mount3D<CascadeData> = async (el, data, o) => {
  const st: Stage = await createStage(el, { reduced: o.reduced, tilt: [0.62, 0], distance: 12.5 });
  const { THREE } = st;
  const layer = new THREE.Group();
  st.root.add(layer);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:absolute;inset:0;pointer-events:none;font-size:11px;color:var(--ink)';
  el.appendChild(labels);
  let cur = data;
  let built: Cascade | null = null;
  let meshes = new Map<string, InstanceType<typeof THREE.Mesh>>();
  let halos = new Map<string, InstanceType<typeof THREE.Mesh>>();
  let pickables: InstanceType<typeof THREE.Mesh>[] = [];
  let anchors: { el: HTMLDivElement; m: InstanceType<typeof THREE.Mesh>; w: number; h: number }[] = [];
  let measured = 0; // the frame width the names were measured at
  let ring: InstanceType<typeof THREE.Mesh> | null = null;

  const build = (d: CascadeData) => {
    for (const ch of [...layer.children]) {
      layer.remove(ch);
      (ch as InstanceType<typeof THREE.Mesh>).geometry?.dispose();
    }
    labels.replaceChildren();
    meshes = new Map();
    halos = new Map();
    pickables = [];
    anchors = [];
    measured = 0;
    const pos = layout(d.c);
    const V = (k: string) => new THREE.Vector3(...(pos.get(k) ?? [0, 0, 0]));
    const maxShared = Math.max(1, ...d.c.nodes.filter((n) => n.hop > 0).map((n) => n.shared));
    // edges, thicker where more shipments share them
    const seg: number[] = [];
    for (const e of d.c.edges) {
      const a = V(e.from),
        b = V(e.to);
      seg.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    layer.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: d.colors.muted, transparent: true, opacity: 0.45 })));
    // guide rings
    for (const [r, y] of [
      [2.4, 0],
      [4.1, -0.6],
    ]) {
      const rg = new THREE.Mesh(new THREE.RingGeometry(r - 0.006, r + 0.006, 96), new THREE.MeshBasicMaterial({ color: d.colors.line, side: THREE.DoubleSide, transparent: true, opacity: 0.8 }));
      rg.rotation.x = -Math.PI / 2;
      rg.position.y = y;
      layer.add(rg);
    }
    ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: d.colors.amber, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2;
    layer.add(ring);
    const add = (n: CascadeNode) => {
      const r = n.hop === 0 ? 0.36 : 0.1 + 0.22 * Math.sqrt(n.shared / maxShared);
      const m = new THREE.Mesh(n.scope === 'client' ? new THREE.OctahedronGeometry(r * 1.1) : n.scope === 'carrier' ? new THREE.BoxGeometry(r * 1.5, r * 1.5, r * 1.5) : n.scope === 'lane' ? new THREE.CylinderGeometry(r * 0.9, r * 0.9, r * 1.4, 16) : n.scope === 'supplier' ? new THREE.ConeGeometry(r * 1.05, r * 1.9, 20) : new THREE.SphereGeometry(r, 24, 16), new THREE.MeshStandardMaterial({ color: d.colors.amber, roughness: 0.35, metalness: 0.1, emissive: d.colors.amber, emissiveIntensity: 0.25 }));
      m.position.copy(V(n.key));
      m.userData.key = n.key;
      m.userData.r = r;
      layer.add(m);
      meshes.set(n.key, m);
      pickables.push(m);
      const h = new THREE.Mesh(new THREE.RingGeometry(r * 1.4, r * 1.4 + 0.045, 40), new THREE.MeshBasicMaterial({ color: d.colors.red, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false }));
      h.position.copy(m.position);
      layer.add(h);
      halos.set(n.key, h);
      if (n.hop !== 1 || n.shared >= maxShared * 0.5 || d.c.nodes.length <= 10) {
        const div = document.createElement('div');
        div.textContent = d.names[n.key] ?? n.subject;
        // hidden until a frame has placed it, or every name is first seen piled up in the corner
        div.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:15px;${n.hop === 0 ? 'font-weight:600;' : ''}text-shadow:0 0 3px var(--panel),0 0 3px var(--panel)`;
        labels.appendChild(div);
        anchors.push({ el: div, m, w: 0, h: 0 });
      }
    };
    d.c.nodes.forEach(add);
    built = d.c;
  };

  const paint = (d: CascadeData) => {
    for (const n of d.c.nodes) {
      const s = statusAt(d.c, n, d.day);
      const m = meshes.get(n.key);
      const col = new THREE.Color(tone(s, d.colors));
      if (m) {
        const mat = m.material as InstanceType<typeof THREE.MeshStandardMaterial>;
        mat.color.copy(col);
        mat.emissive.copy(col);
      }
      const h = halos.get(n.key);
      if (h) (h.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity = s === 'out' || s === 'lost' ? 0.95 : 0;
    }
  };

  st.onFrame = (t) => {
    const frac = Math.min(1, cur.day / Math.max(0.5, cur.c.ttrDays));
    if (ring) {
      const pulse = st.reduced ? 0 : (t * 0.5) % 1;
      const r = 0.4 + 3.9 * frac + (st.reduced ? 0 : 0.15 * Math.sin(pulse * Math.PI * 2));
      ring.scale.setScalar(Math.max(0.05, r));
      ring.position.y = 0.7 - 1.3 * frac;
      (ring.material as InstanceType<typeof THREE.MeshBasicMaterial>).opacity = cur.day >= cur.c.ttrDays ? 0 : 0.35;
    }
    // a ring round a node lost or run out, always facing the viewer, so it does not rest on red alone
    const face = layer.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(st.camera.quaternion);
    for (const [k, h] of halos) {
      h.quaternion.copy(face);
      const mat = h.material as InstanceType<typeof THREE.MeshBasicMaterial>;
      if (mat.opacity > 0 && !st.reduced) h.scale.setScalar(1 + 0.05 * Math.sin(t * 3 + k.length));
    }
    const wide = labels.clientWidth;
    const frame: Box = [3, 3, wide - 3, labels.clientHeight - 3];
    if (measured !== wide) {
      // on a narrow frame a long name is cut with an ellipsis; pointing at the node and the table give it whole
      for (const q of anchors) {
        q.el.style.maxWidth = `${Math.max(110, Math.round(wide * 0.45))}px`;
        q.w = q.el.offsetWidth + 2;
        q.h = q.el.offsetHeight;
      }
      measured = wide;
    }
    // every shape keeps its own space, so a name never runs over another node
    const at = new Map(pickables.map((m) => {
      const c = st.toScreen(m.position);
      const r = Number(m.userData.r);
      return [m, { ...c, r: Math.max(6, 1.6 * Math.abs(st.toScreen(m.position.clone().setY(m.position.y + r)).y - c.y)) }] as const;
    }));
    const taken: Box[] = [...at.values()].filter((q) => q.visible).map((q) => [q.x - q.r * 0.9, q.y - q.r * 0.9, q.x + q.r * 0.9, q.y + q.r * 0.9]);
    for (const q of anchors) {
      const c = at.get(q.m)!;
      const b = c.visible ? placeAround(taken, c.x, c.y, c.r, q.w, q.h, frame) : null;
      q.el.style.visibility = b ? '' : 'hidden';
      if (!b) continue;
      q.el.style.left = `${b[0]}px`;
      q.el.style.top = `${b[1]}px`;
    }
    return true;
  };
  build(data);
  paint(data);
  st.draw();

  const hover = (e: PointerEvent) => {
    const hit = st.pick(e, pickables);
    if (!hit) return o.onHover(null);
    const key = String(hit.object.userData.key);
    const n = cur.c.nodes.find((x) => x.key === key);
    if (!n) return o.onHover(null);
    const s = statusAt(cur.c, n, cur.day);
    const r = st.canvas.getBoundingClientRect();
    const name = cur.names[key] ?? n.subject;
    const what = cur.c.unit === 'shipments' ? 'shipments in flight' : 'order lines not yet handed over';
    const lines = [
      name,
      n.hop === 0 ? `Lost for ${cur.c.shockDays} days, back to normal on day ${cur.c.ttrDays}; ${n.shared} ${what} through it` : `${n.shared} ${what} shared with the lost node`,
      n.ttsDays != null && n.hop === 1 ? `Time to survive ${n.ttsDays.toFixed(1)} days (${n.coverBasis}); ${n.runsOutDay != null ? `runs out on day ${n.runsOutDay.toFixed(1)}` : 'lasts to recovery'}` : '',
      n.unrecorded ? `Stock cover not recorded for ${n.unrecorded} of ${n.items} items` : '',
      `Day ${cur.day}: ${STATUS_LABEL[s]}`,
      n.hop === 1 && cur.canPick.has(key) ? 'Click to make this the node lost' : '',
    ].filter(Boolean);
    o.onHover({ x: Math.min(e.clientX - r.left, r.width - 290), y: e.clientY - r.top, text: lines.join('\n') });
  };
  const click = (e: PointerEvent) => {
    const hit = st.pick(e, pickables);
    const key = hit ? String(hit.object.userData.key) : '';
    const n = cur.c.nodes.find((x) => x.key === key);
    if (n && n.hop === 1 && cur.canPick.has(key)) o.onPick?.(key);
  };
  const leave = () => o.onHover(null);
  st.canvas.addEventListener('pointermove', hover);
  st.canvas.addEventListener('click', click);
  st.canvas.addEventListener('pointerleave', leave);
  return {
    kind: st.kind,
    update(d) {
      // the lines and rings take their colours when they are built, so a change of look builds them again too
      const again = d.c !== built || d.colors !== cur.colors;
      cur = d;
      if (again) build(d);
      paint(d);
      st.draw();
    },
    dispose() {
      st.canvas.removeEventListener('pointermove', hover);
      st.canvas.removeEventListener('click', click);
      st.canvas.removeEventListener('pointerleave', leave);
      labels.remove();
      st.dispose();
    },
  };
};
