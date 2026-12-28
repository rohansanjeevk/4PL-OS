// A small 3D stage for the uncertainty and risk visuals (#834). Loaded only when a visual asks for it. three.js's
// WebGPU renderer draws with WebGPU where the browser has it and falls back to WebGL 2 by itself; when neither
// starts, createStage rejects and the visual shows its flat (SVG) version with the same facts.
// Only plain materials (no custom shaders), so the same scene runs on either backend. Drag turns the view, the wheel
// zooms; with reduced motion nothing moves by itself and a frame is drawn only when something changes.
import * as THREE from 'three/webgpu';

export type GLKind = 'WebGPU' | 'WebGL';
export interface Stage {
  THREE: typeof THREE;
  kind: GLKind;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** everything drawn goes in here; dragging turns it */
  root: THREE.Group;
  reduced: boolean;
  /** called every frame while animating, with seconds since start; return true to keep animating */
  onFrame: ((t: number) => boolean | void) | null;
  /** draw one frame now (and keep animating if not reduced) */
  draw(): void;
  /** what is under the pointer, among these objects */
  pick(e: { clientX: number; clientY: number }, objects: THREE.Object3D[]): THREE.Intersection | null;
  /** where a point of the root lands on screen, in CSS pixels from the canvas's top left */
  toScreen(p: THREE.Vector3): { x: number; y: number; visible: boolean };
  canvas: HTMLCanvasElement;
  dispose(): void;
}

function webgl2(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

export async function createStage(el: HTMLElement, o: { reduced: boolean; tilt?: [number, number]; distance?: number; background?: string }): Promise<Stage> {
  const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator && !!(navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  let gpuOk = false;
  if (hasGpu) {
    try {
      gpuOk = !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter());
    } catch {
      gpuOk = false;
    }
  }
  if (!gpuOk && !webgl2()) throw new Error('Neither WebGPU nor WebGL is available');
  const renderer = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: !gpuOk });
  await renderer.init();
  const kind: GLKind = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL';
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(new THREE.Color(0x000000), 0);
  const canvas = renderer.domElement as HTMLCanvasElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'pan-y';
  el.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  const root = new THREE.Group();
  scene.add(root);
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(3, 6, 5);
  scene.add(sun);

  let [rx, ry] = o.tilt ?? [0.35, -0.5];
  let dist = o.distance ?? 11;
  const place = () => {
    root.rotation.set(rx, ry, 0);
    canvas.dataset.view = [rx, ry, dist].map((v) => v.toFixed(3)).join(' '); // where it is seen from: tests read it
    // a narrow view steps back so the whole scene stays in frame
    camera.position.set(0, 0, dist * Math.max(1, 1.3 / Math.max(0.2, camera.aspect)));
    camera.lookAt(0, 0, 0);
  };
  place();

  let w = 1,
    h = 1;
  const resize = () => {
    w = Math.max(1, el.clientWidth);
    h = Math.max(1, el.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    place();
    stage.draw();
  };

  const t0 = performance.now();
  let running = false;
  let disposed = false;
  const frame = () => {
    if (disposed) return;
    const keep = stage.onFrame?.((performance.now() - t0) / 1000);
    renderer.render(scene, camera);
    if (!(keep && !o.reduced)) {
      running = false;
      void renderer.setAnimationLoop(null);
    }
  };
  const stage: Stage = {
    THREE,
    kind,
    scene,
    camera,
    root,
    reduced: o.reduced,
    onFrame: null,
    canvas,
    draw() {
      if (disposed) return;
      if (o.reduced) {
        stage.onFrame?.(1e6);
        renderer.render(scene, camera);
        return;
      }
      if (!running) {
        running = true;
        void renderer.setAnimationLoop(frame);
      }
    },
    pick(e, objects) {
      const r = canvas.getBoundingClientRect();
      const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(v, camera);
      return ray.intersectObjects(objects, false)[0] ?? null;
    },
    toScreen(p) {
      const v = p.clone();
      root.updateMatrixWorld();
      v.applyMatrix4(root.matrixWorld).project(camera);
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible: v.z < 1 };
    },
    dispose() {
      disposed = true;
      ro.disconnect();
      void renderer.setAnimationLoop(null);
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
      root.traverse((x) => {
        const m = x as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((y) => y.dispose());
        else mat?.dispose?.();
      });
      renderer.dispose();
      canvas.remove();
    },
  };

  // drag to turn, wheel to zoom
  let drag: { x: number; y: number; rx: number; ry: number } | null = null;
  const down = (e: PointerEvent) => {
    drag = { x: e.clientX, y: e.clientY, rx, ry };
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    ry = drag.ry + (e.clientX - drag.x) * 0.006;
    rx = Math.max(-0.2, Math.min(1.3, drag.rx + (e.clientY - drag.y) * 0.005));
    place();
    if (o.reduced) stage.draw();
    else if (!running) stage.draw();
  };
  const up = () => {
    drag = null;
  };
  const wheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && !e.shiftKey) return; // plain wheel scrolls the page
    e.preventDefault();
    dist = Math.max(5, Math.min(24, dist * (1 + Math.sign(e.deltaY) * 0.08)));
    place();
    stage.draw();
  };
  canvas.addEventListener('pointerdown', down);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  const ro = new ResizeObserver(resize);
  ro.observe(el);
  resize();
  return stage;
}

/** A thin flat quad from a to b, width `wd`, lying in the plane facing +z. */
export function ribbon(a: THREE.Vector3, b: THREE.Vector3, wd: number, mat: THREE.Material): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const n = new THREE.Vector3(-d.y, d.x, 0).normalize().multiplyScalar(wd / 2);
  const g = new THREE.BufferGeometry();
  const p = [a.clone().add(n), a.clone().sub(n), b.clone().add(n), b.clone().sub(n)];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p.flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return new THREE.Mesh(g, mat);
}
