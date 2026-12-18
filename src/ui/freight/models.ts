import * as T from 'three';
import { DRACOLoader } from './DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

const urls = {
  truck: new URL('./truck.drc.wasm', import.meta.url).href,
  container: new URL('./container.drc.wasm', import.meta.url).href,
  rack: new URL('./rack.drc.wasm', import.meta.url).href,
  crane: new URL('./crane.drc.wasm', import.meta.url).href,
  pallet: new URL('./pallet.drc.wasm', import.meta.url).href,
};

export async function models<K extends keyof typeof urls>(renderer: T.WebGLRenderer, names: K[]) {
  // the trimmed loader fetches only the WebAssembly decoder and its wrapper, decoder.txt (#339)
  const draco = new DRACOLoader().setWorkerLimit(1);
  const ktx = new KTX2Loader().detectSupport(renderer);
  const geometry = {} as Record<K, T.BufferGeometry>;
  let map: T.Texture | undefined;
  function dispose() {
    names.forEach(name => geometry[name]?.dispose());
    map?.dispose();
  }
  try {
    map = await ktx.loadAsync(new URL('./paint.ktx2.wasm', import.meta.url).href);
    map.colorSpace = T.SRGBColorSpace;
    map.magFilter = map.minFilter = T.NearestFilter;
    map.needsUpdate = true;
    for (const name of names) geometry[name] = await draco.loadAsync(urls[name]);
    return { geometry, map, dispose };
  } catch (error) {
    dispose();
    throw error;
  } finally {
    draco.dispose();
    ktx.dispose();
  }
}
