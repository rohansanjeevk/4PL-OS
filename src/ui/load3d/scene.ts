// The WebGL view of a 3D loading plan (#178). Plain three.js, no React: the panel pushes the unit and the step in.
// The unit is drawn as a wire frame with its floor, the front wall to the left, and each package as a box; boxes
// after the current step are hidden and the current one is outlined. The planner turns the view by dragging.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Unit3D } from '@/kernel/pack3d';

export interface ViewBox {
  colour: string; // CSS colour
}

/** The unit's frame and floor, and the outlines and front wall. */
export interface LoadLines {
  line: string;
  ink: string;
}
type Drawn = THREE.Object3D & { material: THREE.MeshBasicMaterial | THREE.LineBasicMaterial };

export class LoadScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
  private controls: OrbitControls;
  private ro: ResizeObserver;
  private unitGroup = new THREE.Group();
  private boxes: THREE.Mesh[] = [];
  private edges: THREE.LineSegments[] = [];
  private lined: Drawn[] = [];
  private inked: Drawn[] = [];
  private raf = 0;
  private dirty = true;

  private host: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const sun = new THREE.DirectionalLight(0xffffff, 0.85);
    sun.position.set(-4, 8, 6);
    this.scene.add(sun);
    this.scene.add(this.unitGroup);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // it glides to a stop after a turn, unless the person asked for less motion
    this.controls.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls.addEventListener('change', () => this.moved());
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
  }

  private resize() {
    const w = this.host.clientWidth || 600;
    const h = this.host.clientHeight || 320;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = `${h}px`;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Draw again, and say where the view is seen from: the canvas's `data-view`, which tests read. */
  private moved() {
    this.dirty = true;
    this.renderer.domElement.dataset.view = this.camera.position.toArray().map((v) => v.toFixed(3)).join(' ');
  }

  private releasePallet?: () => void;

  private clear() {
    this.releasePallet?.();
    this.releasePallet = undefined;
    this.unitGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    this.unitGroup.clear();
    this.boxes = [];
    this.edges = [];
    this.lined = [];
    this.inked = [];
  }

  /** New colours for the lines, with the view and the step as they are. */
  setLines({ line, ink }: LoadLines) {
    for (const o of this.lined) o.material.color.set(line);
    for (const o of this.inked) o.material.color.set(ink);
    this.dirty = true;
  }

  /** Draws a unit. Plan metres map to the scene as x along the length, y up, z across. */
  setUnit(u: Unit3D, colours: string[], { line, ink }: LoadLines) {
    this.clear();
    const s = u.spec;
    // floor and wire frame of the inside
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(s.l, s.w), new THREE.MeshBasicMaterial({ color: line, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(s.l / 2, 0, s.w / 2);
    this.unitGroup.add(floor);
    const frame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(s.l, s.h, s.w)), new THREE.LineBasicMaterial({ color: line }));
    frame.position.set(s.l / 2, s.h / 2, s.w / 2);
    this.unitGroup.add(frame);
    // the front wall, shaded, so the planner always knows which end is which
    const front = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshBasicMaterial({ color: ink, transparent: true, opacity: 0.12, side: THREE.DoubleSide }));
    front.rotation.y = Math.PI / 2;
    front.position.set(0, s.h / 2, s.w / 2);
    this.unitGroup.add(front);
    this.lined = [floor, frame];
    this.inked = [front];
    u.boxes.forEach((p, i) => {
      const g = new THREE.BoxGeometry(p.l - 0.01, p.h - 0.01, p.w - 0.01);
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color(colours[i] || '#888') }));
      m.position.set(p.x + p.l / 2, p.z + p.h / 2, p.y + p.w / 2);
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity: 0.35 }));
      e.position.copy(m.position);
      this.unitGroup.add(m, e);
      this.boxes.push(m);
      this.edges.push(e);
      this.inked.push(e);
    });
    // Keep the step controls, outline and plan colours, even while the model loads.
    const boxes = this.boxes;
    if (u.boxes.some(p => p.box.pack.kind === 'pallet')) {
      void import('../freight/models').then(({ models }) => models(this.renderer, ['pallet'])).then(asset => {
        if (boxes !== this.boxes) return asset.dispose();
        this.releasePallet = asset.dispose;
        u.boxes.forEach((p, i) => {
          if (p.box.pack.kind !== 'pallet') return;
          const mesh = boxes[i];
          mesh.geometry.dispose();
          mesh.geometry = asset.geometry.pallet;
          mesh.scale.set(p.l - 0.01, p.h - 0.01, p.w - 0.01);
          mesh.position.y = p.z + 0.005;
          const material = mesh.material as THREE.MeshLambertMaterial;
          material.map = asset.map;
          material.needsUpdate = true;
        });
        this.dirty = true;
      }).catch(() => { /* The original sized boxes remain usable offline. */ });
    }
    // look from the doors, a little above and to the side
    const r = Math.max(s.l, s.w * 2, s.h * 2);
    this.controls.target.set(s.l / 2, s.h / 3, s.w / 2);
    this.camera.position.set(s.l * 1.15, s.h * 2.2, s.w / 2 + r * 0.95);
    this.camera.far = r * 10;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.moved();
  }

  /** Shows the boxes up to a loading step (1-based) and outlines that step's box. */
  setStep(step: number) {
    this.boxes.forEach((m, i) => {
      const shown = i < step;
      m.visible = shown;
      this.edges[i].visible = shown;
      const mat = this.edges[i].material as THREE.LineBasicMaterial;
      mat.opacity = i === step - 1 ? 1 : 0.35;
      (m.material as THREE.MeshLambertMaterial).emissive = new THREE.Color(i === step - 1 ? 0x333333 : 0x000000);
    });
    this.dirty = true;
  }

  private last = 0;
  private loop = (t = 0) => {
    this.raf = requestAnimationFrame(this.loop);
    // a tenth of what is left of a turn each sixtieth of a second, however fast this machine draws: counted in frames
    // instead, a slow one glided for eight seconds (#1606)
    this.controls.dampingFactor = 1 - Math.pow(0.9, Math.max(1, t - this.last) / (1000 / 60));
    this.last = t;
    this.controls.update();
    if (!this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.clear();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
