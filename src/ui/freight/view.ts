import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { models } from './models';

export function showFreight(host: HTMLElement, yard: boolean, status: (message: string) => void) {
  const renderer = new T.WebGLRenderer({ antialias: true });
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(36, 1, 0.1, 160);
  const controls = new OrbitControls(camera, renderer.domElement);
  const light = new T.DirectionalLight(0xfff4da, 2.1);
  light.position.set(7, 12, 5);
  scene.background = new T.Color(0xe4edf2);
  scene.add(light, new T.HemisphereLight(0xffffff, 0xb7cada, 1.8));
  host.appendChild(renderer.domElement);
  let stopped = false;
  let release: (() => void) | undefined;
  const draw = () => renderer.render(scene, camera);
  const resize = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.position.set(17, 13, 19).multiplyScalar(Math.max(1, 1 / camera.aspect));
    camera.updateProjectionMatrix();
    renderer.setSize(host.clientWidth, host.clientHeight);
    controls.update();
    draw();
  };
  controls.target.set(0, yard ? 2.8 : 2, 0);
  controls.maxPolarAngle = Math.PI / 2;
  controls.minDistance = 5;
  controls.maxDistance = 85;
  controls.addEventListener('change', draw);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  const block = new T.BoxGeometry();
  const materials = new Map<number, T.MeshStandardMaterial>();
  function box(color: number, x: number, y: number, z: number, l: number, h: number, w: number) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color }));
    const mesh = new T.Mesh(block, materials.get(color));
    mesh.scale.set(l, h, w);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  }
  const paint = new T.MeshStandardMaterial();
  void models(renderer, ['truck', 'container', yard ? 'crane' : 'rack']).then(asset => {
    if (stopped) return asset.dispose();
    release = asset.dispose;
    paint.map = asset.map;
    function place(name: keyof typeof asset.geometry, x: number, y: number, z: number) {
      const mesh = new T.Mesh(asset.geometry[name], paint);
      mesh.position.set(x, y, z);
      scene.add(mesh);
    }
    box(0x516273, 0, -0.14, 0, 17, 0.28, 14);
    for (const z of [-6, -2, 2, 6]) box(0xffcd56, 0, 0.01, z, 13, 0.02, 0.09);
    if (yard) {
      place('crane', -1, 0, -3);
      place('container', -1, 1.58, -3);
      place('container', -2, 0, 0.6);
      place('container', -2, 2.6, 0.6);
    } else {
      box(0x91a5b3, -7, 3, 0, 2, 6, 14);
      for (const z of [-4, 0, 4]) {
        box(0x253848, -5.9, 2.2, z, 0.2, 4.4, 3.5);
        for (let i = 0; i < 12; i++) box(0xc6d4dc, -5.76, 1.17 + i * 0.26, z, 0.12, 0.24, 3.1);
      }
      place('rack', -1, 0, -4);
      place('truck', -1, 0, 0);
    }
    place('truck', -1, 0, 4);
    place('container', -2.52, 1.04, 4);
    resize();
    status(yard ? 'Yard model ready.' : 'Dock model ready.');
  }).catch(() => {
    if (!stopped) status('The models could not load. Close the view and try again.');
  });
  return () => {
    stopped = true;
    observer.disconnect();
    controls.dispose();
    release?.();
    paint.dispose();
    materials.forEach(material => material.dispose());
    block.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
