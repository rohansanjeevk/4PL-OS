// The WebGL scene behind the Globe app. Plain three.js, no React: the page pushes data in and reads labels out.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LAND_B64 } from '@/assets/land';
import { LOCATIONS, LOC } from '@/kernel/ref';
import { pointAt, toV, type Route, type V3 } from '@/kernel/geo';

export type Tone = 'ok' | 'risk' | 'late';
export interface Head {
  id: string;
  pos: V3;
  tone: Tone;
  route?: Route;
  u: number;
  dim?: boolean;
}
export interface Pillar {
  loc: string;
  hours: number; // delay the network is seeing added here now
  tone: 'calm' | 'raised' | 'incident';
}
export interface Ring {
  loc: string;
  tone: 'high' | 'critical' | 'sim';
}
/** a place with world news (#534): larger with more matches, faster and brighter on an attention spike */
export interface NewsMark {
  loc: string;
  n: number;
  spike: boolean;
  sel: boolean;
}
export interface LabelOut {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

const C = {
  ok: 0x3fe0c5,
  risk: 0xffb648,
  late: 0xff5b4a,
  net: 0x7db4ff,
  lane: 0x3d6fc0,
  landDay: 0x86a8e6,
  landNight: 0x40649f,
  sea: 0x060a13,
  rim: 0x2f7bff,
  calm: 0x9cc4ff,
  sim: 0xc78bff,
  news: 0xc9f4ff,
};
const lin = (hex: number) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b] as const;
};

const POINT_VS = `
attribute float size;
attribute vec4 tint;
varying vec4 vTint;
uniform float dpr;
uniform float zoom;
void main() {
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * dpr * zoom;
  gl_Position = projectionMatrix * mv;
}`;
const POINT_FS = `
varying vec4 vTint;
uniform float halo;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float core = smoothstep(0.42, 0.3, r);
  float glow = (1.0 - r) * (1.0 - r) * halo;
  gl_FragColor = vec4(vTint.rgb, vTint.a * max(core, glow));
  #include <colorspace_fragment>
}`;

export class GlobeScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.05, 200);
  private controls: OrbitControls;
  private raf = 0;
  private t0 = performance.now();
  private el: HTMLElement;
  private ro: ResizeObserver;
  private uniforms = { time: { value: 0 }, sun: { value: new THREE.Vector3(1, 0, 0) }, dpr: { value: 1 }, zoom: { value: 1 } };
  private heads: THREE.Points;
  private headList: Head[] = [];
  private net: THREE.Points;
  private trails: THREE.LineSegments;
  private pillars = new THREE.Group();
  private rings = new THREE.Group();
  private lanes = new THREE.Group();
  private heat = new THREE.Group(); // lanes coloured by a measure (#210)
  private heatRoutes: { key: string; pts: V3[] }[] = [];
  private laneKeys = new Set<string>();
  private selected = new THREE.Group();
  private fly: { from: THREE.Vector3; to: THREE.Vector3; t0: number; ms: number } | null = null;
  private shiftX = 0;
  private w = 1;
  private h = 1;
  private idleAt = 0;
  private reduced = false;
  onFrame: ((labels: LabelOut[], dist: number) => void) | null = null;
  static = false;

  constructor(el: HTMLElement) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x03050a, 1);
    el.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = toV(17, 66, 4.5);
    this.camera.position.set(start[0], start[1], start[2]);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.6;
    this.controls.minDistance = 1.32;
    this.controls.maxDistance = 7;
    this.controls.autoRotate = !this.reduced;
    this.controls.autoRotateSpeed = 0.18;
    this.controls.addEventListener('start', () => {
      this.controls.autoRotate = false;
      this.fly = null;
      this.idleAt = performance.now();
    });

    this.buildStatic();
    // dynamic layers
    this.net = this.makePoints(6000, 0.55);
    this.heads = this.makePoints(1200, 0.5);
    this.scene.add(this.net, this.heads);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1200 * 14 * 2 * 3), 3));
    tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(1200 * 14 * 2 * 4), 4));
    tg.setDrawRange(0, 0);
    this.trails = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.trails.frustumCulled = false;
    this.scene.add(this.trails, this.lanes, this.heat, this.pillars, this.rings, this.selected);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
    this.setSun(Date.now());
    if (!(window as any).__GLOBE_STATIC) this.loop();
    else this.static = true;
    (window as any).__globe = this;
  }

  private makePoints(max: number, halo: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
    g.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(max * 4), 4));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(max), 1));
    g.setDrawRange(0, 0);
    const m = new THREE.ShaderMaterial({
      uniforms: { dpr: this.uniforms.dpr, zoom: this.uniforms.zoom, halo: { value: halo } },
      vertexShader: POINT_VS,
      fragmentShader: POINT_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }

  private buildStatic() {
    // stars
    const sp = new Float32Array(1400 * 3);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 1400; i++) {
      const v = toV(Math.asin(rnd() * 2 - 1) * 57.3, rnd() * 360 - 180, 60);
      sp.set(v, i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x8ea4cc, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false })));

    // the sphere: near-black sea, a little daylight, a lit limb
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.997, 96, 64),
      new THREE.ShaderMaterial({
        uniforms: { sun: this.uniforms.sun, sea: { value: new THREE.Color(C.sea) }, rim: { value: new THREE.Color(C.rim) } },
        vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(normalMatrix * normal); vW = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 sun; uniform vec3 sea; uniform vec3 rim; varying vec3 vN; varying vec3 vW;
          void main(){ float day = smoothstep(-0.25, 0.5, dot(vW, sun)); float f = pow(1.0 - max(0.0, vN.z), 3.2);
          vec3 c = sea * (1.0 + 1.6 * day) + rim * f * 0.55; gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          }`,
      }),
    );
    this.scene.add(sphere);
    // atmosphere
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(1.16, 64, 48),
      new THREE.ShaderMaterial({
        uniforms: { rim: { value: new THREE.Color(C.rim) } },
        vertexShader: `varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 rim; varying vec3 vN; void main(){ float i = pow(clamp(-vN.z * 1.9, 0.0, 1.0), 3.0); gl_FragColor = vec4(rim, i * 0.8);
          #include <colorspace_fragment>
          }`,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.scene.add(atmo);

    // graticule
    const gp: number[] = [];
    const seg = (a: V3, b: V3) => gp.push(...a, ...b);
    for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 4) seg(toV(lat, lon, 1.0005), toV(lat, lon + 4, 1.0005));
    for (let lon = -180; lon < 180; lon += 30) for (let lat = -80; lat < 80; lat += 4) seg(toV(lat, lon, 1.0005), toV(lat + 4, lon, 1.0005));
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gp), 3));
    this.scene.add(new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0x244068, transparent: true, opacity: 0.28, depthWrite: false })));

    // land, as a field of dots that brighten on the day side
    const raw = atob(LAND_B64);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const ll = new Int16Array(bytes.buffer);
    const lp = new Float32Array((ll.length / 2) * 3);
    for (let i = 0; i < ll.length / 2; i++) lp.set(toV(ll[i * 2] / 100, ll[i * 2 + 1] / 100, 1.001), i * 3);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3));
    const land = new THREE.Points(
      lg,
      new THREE.ShaderMaterial({
        uniforms: { sun: this.uniforms.sun, dpr: this.uniforms.dpr, zoom: this.uniforms.zoom, day: { value: new THREE.Color(C.landDay) }, night: { value: new THREE.Color(C.landNight) } },
        vertexShader: `uniform vec3 sun; uniform float dpr; uniform float zoom; varying float vDay; void main(){ vDay = smoothstep(-0.2, 0.35, dot(normalize(position), sun)); gl_PointSize = 2.3 * dpr * zoom; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 day; uniform vec3 night; varying float vDay; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard; gl_FragColor = vec4(mix(night, day, vDay), mix(0.7, 0.95, vDay) * smoothstep(1.0, 0.55, r));
          #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.scene.add(land);

    this.setPlaces();
  }

  private places?: THREE.Points;
  /** the places on the globe; called again when the team adds, moves or removes a place */
  setPlaces() {
    if (this.places) {
      this.scene.remove(this.places);
      this.places.geometry.dispose();
      (this.places.material as THREE.Material).dispose();
    }
    const pg = new THREE.BufferGeometry();
    const pp = new Float32Array(LOCATIONS.length * 3);
    LOCATIONS.forEach((l, i) => pp.set(toV(l.lat, l.lon, 1.004), i * 3));
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    this.places = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xdfe9ff, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false }));
    this.scene.add(this.places);
  }

  /** a lane the network uses: a faint line with light streaming along it in the direction of travel */
  addLane(r: Route) {
    if (this.laneKeys.has(r.key)) return;
    this.laneKeys.add(r.key);
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(r.pts.length * 3);
    r.pts.forEach((v, i) => p.set(v, i * 3));
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('u', new THREE.BufferAttribute(new Float32Array(r.cum), 1));
    const n = Math.max(2, Math.round(r.length / 0.09));
    const speed = r.mode === 'air' ? 0.5 : r.mode === 'road' ? 0.32 : 0.16;
    const m = new THREE.ShaderMaterial({
      uniforms: { time: this.uniforms.time, col: { value: new THREE.Color(C.lane) }, n: { value: n }, speed: { value: this.reduced ? 0 : speed / n } },
      vertexShader: `attribute float u; varying float vU; void main(){ vU = u; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float time; uniform vec3 col; uniform float n; uniform float speed; varying float vU;
        void main(){ float w = fract(vU * n - time * speed * n); float pulse = pow(w, 7.0); gl_FragColor = vec4(col * (1.0 + 1.6 * pulse), 0.34 + 0.6 * pulse);
        #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.lanes.add(new THREE.Line(g, m));
  }

  /** take every streaming lane off, before the lanes of another lane book are added (#370) */
  clearLanes() {
    for (const c of [...this.lanes.children]) {
      const l = c as THREE.Line;
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
      this.lanes.remove(c);
    }
    this.laneKeys.clear();
  }

  /** lanes coloured by a measure, in place of the streaming lanes; null puts the streaming lanes back */
  setHeat(items: { key: string; route: { pts: V3[] }; color: string; hot?: boolean }[] | null) {
    for (const c of [...this.heat.children]) {
      const l = c as THREE.Line;
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
      this.heat.remove(c);
    }
    this.heatRoutes = [];
    this.lanes.visible = !items;
    if (!items) return;
    for (const it of items) {
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(it.route.pts.length * 3);
      it.route.pts.forEach((v, i) => p.set([v[0] * 1.003, v[1] * 1.003, v[2] * 1.003], i * 3));
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.heat.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: new THREE.Color(it.color), transparent: true, opacity: it.hot ? 1 : 0.9, depthWrite: false })));
      if (it.hot) this.heat.add(new THREE.Line(g.clone(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false })));
      this.heatRoutes.push({ key: it.key, pts: it.route.pts });
    }
  }
  /** the coloured lane nearest a pointer position, within reach */
  pickLane(x: number, y: number): string | null {
    let best: string | null = null,
      bd = 9 * 9;
    const v = new THREE.Vector3();
    for (const r of this.heatRoutes) {
      const step = Math.max(1, Math.floor(r.pts.length / 80));
      for (let i = 0; i < r.pts.length; i += step) {
        v.set(r.pts[i][0], r.pts[i][1], r.pts[i][2]);
        const p = this.project(v);
        if (!p.front) continue;
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bd) {
          bd = d;
          best = r.key;
        }
      }
    }
    return best;
  }

  setSun(t: number) {
    const d = new Date(t);
    const doy = (t - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5;
    const decl = -23.44 * Math.cos((2 * Math.PI * (doy + 10)) / 365);
    const lon = -15 * (d.getUTCHours() + d.getUTCMinutes() / 60 - 12);
    const v = toV(decl, lon);
    this.uniforms.sun.value.set(v[0], v[1], v[2]);
  }

  /** the wider network: thousands of journeys as small lights */
  setNetwork(pos: V3[]) {
    const g = this.net.geometry;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const c = g.getAttribute('tint') as THREE.BufferAttribute;
    const s = g.getAttribute('size') as THREE.BufferAttribute;
    const col = lin(C.net);
    const n = Math.min(pos.length, p.count);
    for (let i = 0; i < n; i++) {
      p.setXYZ(i, pos[i][0], pos[i][1], pos[i][2]);
      c.setXYZW(i, col[0], col[1], col[2], 0.7);
      s.setX(i, 3.4);
    }
    p.needsUpdate = c.needsUpdate = s.needsUpdate = true;
    g.setDrawRange(0, n);
  }

  /** tracked shipments: bright heads with a short tail along the route behind them */
  setHeads(list: Head[]) {
    this.headList = list;
    const g = this.heads.geometry;
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const c = g.getAttribute('tint') as THREE.BufferAttribute;
    const s = g.getAttribute('size') as THREE.BufferAttribute;
    const tp = this.trails.geometry.getAttribute('position') as THREE.BufferAttribute;
    const tc = this.trails.geometry.getAttribute('color') as THREE.BufferAttribute;
    const n = Math.min(list.length, p.count);
    let ti = 0;
    for (let i = 0; i < n; i++) {
      const hd = list[i];
      const col = lin(C[hd.tone]);
      const a = hd.dim ? 0.25 : 1;
      p.setXYZ(i, hd.pos[0] * 1.0015, hd.pos[1] * 1.0015, hd.pos[2] * 1.0015);
      c.setXYZW(i, col[0], col[1], col[2], a);
      s.setX(i, hd.tone === 'ok' ? 9 : 11.5);
      if (hd.route && !hd.dim) {
        const len = Math.min(hd.u, hd.route.mode === 'ocean' ? 0.07 : 0.22);
        const SEG = 14;
        for (let k = 0; k < SEG; k++) {
          const a0 = pointAt(hd.route, hd.u - (len * k) / SEG),
            a1 = pointAt(hd.route, hd.u - (len * (k + 1)) / SEG);
          tp.setXYZ(ti, a0[0] * 1.001, a0[1] * 1.001, a0[2] * 1.001);
          tp.setXYZ(ti + 1, a1[0] * 1.001, a1[1] * 1.001, a1[2] * 1.001);
          const f0 = (1 - k / SEG) ** 1.6,
            f1 = (1 - (k + 1) / SEG) ** 1.6;
          tc.setXYZW(ti, col[0], col[1], col[2], 0.9 * f0);
          tc.setXYZW(ti + 1, col[0], col[1], col[2], 0.9 * f1);
          ti += 2;
        }
      }
    }
    p.needsUpdate = c.needsUpdate = s.needsUpdate = tp.needsUpdate = tc.needsUpdate = true;
    g.setDrawRange(0, n);
    this.trails.geometry.setDrawRange(0, ti);
  }

  /** columns of light at each place: height is the delay the network is seeing there now */
  setPillars(list: Pillar[]) {
    for (const o of [...this.pillars.children]) {
      this.pillars.remove(o);
      (o as THREE.Mesh).geometry.dispose();
      ((o as THREE.Mesh).material as THREE.Material).dispose();
    }
    for (const p of list) {
      const L = LOC[p.loc];
      if (!L || p.hours < 3) continue;
      const hgt = Math.min(0.34, 0.012 + p.hours / 260);
      const g = new THREE.CylinderGeometry(0.0038, 0.0038, hgt, 8, 1, true);
      g.translate(0, hgt / 2, 0);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: p.tone === 'incident' ? C.late : p.tone === 'raised' ? C.risk : C.calm, transparent: true, opacity: p.tone === 'calm' ? 0.5 : 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      const n = new THREE.Vector3(...toV(L.lat, L.lon));
      m.position.copy(n).multiplyScalar(1.003);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      this.pillars.add(m);
    }
  }

  /** world news (#534): a holographic marker per place, so it never reads as a radar incident (those pulse outward).
   *  A segmented reticle that turns slowly, a soft core glow and a light beam whose height grows with the matches.
   *  A spike turns faster and glows brighter; the selected place is brightest. Still when motion is reduced. */
  private newsGroup = new THREE.Group();
  private newsOn = false;
  setNews(list: NewsMark[]) {
    if (!this.newsOn) {
      this.scene.add(this.newsGroup);
      this.newsOn = true;
    }
    for (const o of [...this.newsGroup.children]) {
      this.newsGroup.remove(o);
      (o as THREE.Mesh).geometry.dispose();
      ((o as THREE.Mesh).material as THREE.Material).dispose();
    }
    const col = new THREE.Color(C.news);
    for (const r of list) {
      const L = LOC[r.loc];
      if (!L) continue;
      const n = new THREE.Vector3(...toV(L.lat, L.lon));
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      const size = 0.09 + Math.min(0.08, Math.log2(1 + r.n) * 0.016) + (r.sel ? 0.03 : 0);
      const reticle = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size),
        new THREE.ShaderMaterial({
          uniforms: { time: this.uniforms.time, col: { value: col }, speed: { value: this.reduced ? 0 : r.spike ? 0.9 : 0.25 }, gain: { value: r.sel ? 1.4 : r.spike ? 1.15 : 0.8 }, seed: { value: (L.lat * 7.1 + L.lon * 3.7) % 6.283 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform float time; uniform vec3 col; uniform float speed; uniform float gain; uniform float seed; varying vec2 vUv;
            void main(){
              vec2 p = vUv - 0.5; float r = length(p) * 2.0; float a = atan(p.y, p.x);
              float spin = a + time * speed + seed;
              float outer = smoothstep(0.035, 0.0, abs(r - 0.86)) * step(0.5, fract(spin * 6.0 / 6.2832));
              float inner = smoothstep(0.025, 0.0, abs(r - 0.56)) * step(0.35, fract(-(a - time * speed * 1.7 + seed) * 3.0 / 6.2832));
              float ticks = smoothstep(0.02, 0.0, abs(r - 0.97)) * step(0.85, fract(a * 24.0 / 6.2832));
              float core = exp(-r * r * 26.0) * 0.9;
              float scan = 0.85 + 0.15 * sin(r * 40.0 - time * 3.0 * speed);
              float alpha = (outer * 0.95 + inner * 0.7 + ticks * 0.55 + core) * gain * scan;
              gl_FragColor = vec4(col * (0.8 + core), clamp(alpha, 0.0, 1.0));
              #include <colorspace_fragment>
            }`,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      reticle.position.copy(n).multiplyScalar(1.008);
      reticle.quaternion.copy(q);
      this.newsGroup.add(reticle);
      // the beam: a thin open cylinder standing on the place, fading upward
      const h = 0.06 + Math.min(0.28, Math.log2(1 + r.n) * 0.05) + (r.spike ? 0.06 : 0);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0035, 0.0055, h, 12, 1, true),
        new THREE.ShaderMaterial({
          uniforms: { time: this.uniforms.time, col: { value: col }, gain: { value: r.sel ? 1.3 : r.spike ? 1.05 : 0.7 }, still: { value: this.reduced ? 1 : 0 } },
          vertexShader: `varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform float time; uniform vec3 col; uniform float gain; uniform float still; varying float vY;
            void main(){ float pulse = still > 0.5 ? 0.0 : smoothstep(0.08, 0.0, abs(fract(time * 0.5) - vY)) * 0.8;
              float a = (pow(1.0 - vY, 1.6) * 0.85 + pulse) * gain; gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
              #include <colorspace_fragment>
            }`,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      // CylinderGeometry stands on its y axis: turn y to the surface normal and lift it by half its height
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      beam.position.copy(n).multiplyScalar(1.0 + h / 2);
      this.newsGroup.add(beam);
    }
    if (this.static) this.renderOnce();
  }
  showNews(on: boolean) {
    this.newsGroup.visible = on;
    if (this.static) this.renderOnce();
  }

  /** incidents: rings pulsing outward from the place */
  setRings(list: Ring[]) {
    for (const o of [...this.rings.children]) {
      this.rings.remove(o);
      (o as THREE.Mesh).geometry.dispose();
      ((o as THREE.Mesh).material as THREE.Material).dispose();
    }
    for (const r of list) {
      const L = LOC[r.loc];
      if (!L) continue;
      const m = new THREE.Mesh(
        new THREE.CircleGeometry(r.tone === 'critical' ? 0.15 : 0.11, 48),
        new THREE.ShaderMaterial({
          uniforms: { time: this.uniforms.time, col: { value: new THREE.Color(r.tone === 'sim' ? C.sim : r.tone === 'critical' ? C.late : C.risk) }, still: { value: this.reduced ? 1 : 0 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform float time; uniform vec3 col; uniform float still; varying vec2 vUv;
            void main(){ float r = length(vUv - 0.5) * 2.0; float ph = still > 0.5 ? 0.6 : time * 0.45; float a = 0.0;
            for (int i = 0; i < 3; i++) { float w = fract(ph + float(i) / 3.0); a += smoothstep(0.05, 0.0, abs(r - w)) * (1.0 - w); }
            a += smoothstep(0.16, 0.0, r) * 0.9; gl_FragColor = vec4(col, a * 0.9);
            #include <colorspace_fragment>
            }`,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
        }),
      );
      const n = new THREE.Vector3(...toV(L.lat, L.lon));
      m.position.copy(n).multiplyScalar(1.006);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      this.rings.add(m);
    }
  }

  /** the selected shipment's whole journey, drawn bright */
  setSelected(routes: Route[], tone: Tone = 'ok') {
    for (const o of [...this.selected.children]) {
      this.selected.remove(o);
      (o as THREE.Line).geometry.dispose();
    }
    for (const r of routes) {
      const g = new THREE.BufferGeometry();
      const p = new Float32Array(r.pts.length * 3);
      r.pts.forEach((v, i) => p.set([v[0] * 1.002, v[1] * 1.002, v[2] * 1.002], i * 3));
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      this.selected.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: tone === 'ok' ? 0xffffff : C[tone], transparent: true, opacity: 0.95, depthWrite: false })));
    }
  }

  flyTo(lat: number, lon: number, dist = 2.1) {
    const to = new THREE.Vector3(...toV(lat, lon, dist));
    this.controls.autoRotate = false;
    this.idleAt = performance.now();
    if (this.reduced || this.static) {
      this.camera.position.copy(to);
      this.controls.update();
      return;
    }
    this.fly = { from: this.camera.position.clone(), to, t0: performance.now(), ms: 1400 };
  }

  /** leave room for a panel on the right: the globe's centre moves left by half its width */
  setInset(px: number) {
    this.shiftX = px / 2;
    this.resize();
  }

  private resize() {
    const w = Math.max(1, this.el.clientWidth),
      h = Math.max(1, this.el.clientHeight);
    this.w = w;
    this.h = h;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    this.uniforms.dpr.value = dpr;
    this.camera.aspect = w / h;
    // on a tall, narrow screen widen the view so the whole globe still fits
    this.camera.fov = w < h ? Math.min(78, (2 * Math.atan(Math.tan((16 * Math.PI) / 180) / (w / h)) * 180) / Math.PI) : 32;
    if (this.shiftX && w > 700) this.camera.setViewOffset(w, h, this.shiftX, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (this.static) this.renderOnce();
  }

  private project(v: THREE.Vector3): { x: number; y: number; front: boolean } {
    const camDir = this.camera.position.clone().normalize();
    const front = v.clone().normalize().dot(camDir) > 0.18;
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, front };
  }

  /** nearest tracked shipment to a pointer position, within reach */
  pick(x: number, y: number): string | null {
    let best: string | null = null,
      bd = 15 * 15;
    const v = new THREE.Vector3();
    for (const hd of this.headList) {
      v.set(hd.pos[0], hd.pos[1], hd.pos[2]);
      const p = this.project(v);
      if (!p.front) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = hd.id;
      }
    }
    return best;
  }
  screenOf(pos: V3) {
    return this.project(new THREE.Vector3(pos[0], pos[1], pos[2]));
  }

  renderOnce(time?: number) {
    if (time != null) this.uniforms.time.value = time;
    this.controls.update();
    this.frame();
  }

  private frame() {
    const dist = this.camera.position.length();
    this.uniforms.zoom.value = Math.max(0.8, Math.min(2.6, 4.3 / dist));
    this.renderer.render(this.scene, this.camera);
    if (this.onFrame) {
      const out: LabelOut[] = [];
      const v = new THREE.Vector3();
      for (const l of LOCATIONS) {
        const p = toV(l.lat, l.lon, 1.01);
        const s = this.project(v.set(p[0], p[1], p[2]));
        out.push({ id: l.id, x: s.x, y: s.y, visible: s.front });
      }
      this.onFrame(out, dist);
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    this.uniforms.time.value = (now - this.t0) / 1000;
    if (this.fly) {
      const f = Math.min(1, (now - this.fly.t0) / this.fly.ms);
      const e = f < 0.5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2;
      const a = this.fly.from.clone().normalize(),
        b = this.fly.to.clone().normalize();
      const dir = a.lerp(b, e).normalize();
      const d = this.fly.from.length() + (this.fly.to.length() - this.fly.from.length()) * e;
      this.camera.position.copy(dir.multiplyScalar(d));
      if (f >= 1) this.fly = null;
    } else if (!this.controls.autoRotate && !this.reduced && this.idleAt && now - this.idleAt > 45_000) this.controls.autoRotate = true;
    this.controls.update();
    this.frame();
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    if ((window as any).__globe === this) (window as any).__globe = null;
  }
}
