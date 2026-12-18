// openflow3d loads these only for custom models, WebGPU or USDZ export, which 4PL OS does not use.
// Aliased in package.json "alias" so the artifact stays one file; calling any of them says why it is missing.
const missing = (what: string) =>
  class {
    constructor() {
      throw new Error(`${what} is not included in 4PL OS`);
    }
  };
export const MeshoptDecoder = { ready: Promise.reject(new Error('MeshoptDecoder is not included in 4PL OS')).catch(() => undefined) };
export const DRACOLoader = missing('DRACOLoader');
export const KTX2Loader = missing('KTX2Loader');
export const USDZExporter = missing('USDZExporter');
export const WebGPURenderer = missing('WebGPURenderer');
