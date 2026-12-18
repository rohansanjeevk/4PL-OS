import * as T from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

const urls = {
  truck: new URL('./truck.drc', import.meta.url).href,
  container: new URL('./container.drc', import.meta.url).href,
  rack: new URL('./rack.drc', import.meta.url).href,
  crane: new URL('./crane.drc', import.meta.url).href,
  pallet: new URL('./pallet.drc', import.meta.url).href,
};

export async function models<K extends keyof typeof urls>(renderer: T.WebGLRenderer, names: K[]) {
  // Parcel rewrites .js URLs as modules. The Draco worker needs the original classic script.
  const manager = new T.LoadingManager().setURLModifier(url =>
    url.includes('draco_wasm_wrapper') ? new URL('./decoder.txt', import.meta.url).href : url,
  );
  const draco = new DRACOLoader(manager).setWorkerLimit(1);
  const ktx = new KTX2Loader().detectSupport(renderer);
  const geometry = {} as Record<K, T.BufferGeometry>;
  let map: T.Texture | undefined;
  function dispose() {
    names.forEach(name => geometry[name]?.dispose());
    map?.dispose();
  }
  try {
    map = await ktx.loadAsync(new URL('./paint.ktx2', import.meta.url).href);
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
