// The 3D dock and yard decode their Draco models with two files only (#339): three's WebAssembly decoder and its
// classic-script wrapper (src/ui/freight/decoder.txt), named by the trimmed loader in src/ui/freight/DRACOLoader.js.
// Both bundlers send every import of three's DRACOLoader to that copy (package.json "alias", vite.config.ts).
// This decodes every shipped model with exactly those two files, as the loader's worker does.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { ok, done } from './_ok';

const THREE_DRACO = 'three/examples/jsm/loaders/DRACOLoader.js';
const loader = readFileSync('src/ui/freight/DRACOLoader.js', 'utf8');
const urls = [...loader.matchAll(/new URL\(\s*'([^']+)'/g)].map((m) => m[1]);
ok('the trimmed loader names two decoder files', urls.length === 2, urls.join(', '));
ok('one is the wrapper beside it', urls.includes('./decoder.txt'));
const wasmPath = urls.find((u) => u.endsWith('.wasm')) ?? '';
ok('the other is three’s default WebAssembly decoder', wasmPath.endsWith('three/examples/jsm/libs/draco/draco_decoder.wasm'), wasmPath);
ok('no decoder for browsers without WebAssembly and no glTF variant', !/draco_decoder\.js|gltf/.test(urls.join(' ')));
ok('it keeps setDecoderPath, which openflow3d calls when given a decoder path', /\n\tsetDecoderPath\( path \) \{/.test(loader));
const models = readFileSync('src/ui/freight/models.ts', 'utf8');
ok('the 3D views use the trimmed loader', models.includes("from './DRACOLoader.js'") && !models.includes(THREE_DRACO));

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { alias?: Record<string, string> };
ok('Parcel sends three’s DRACOLoader to the trimmed copy', pkg.alias?.[THREE_DRACO] === './src/ui/freight/DRACOLoader.js', String(pkg.alias?.[THREE_DRACO]));
const vite = readFileSync('vite.config.ts', 'utf8');
ok('so does Vite', vite.includes(JSON.stringify(THREE_DRACO)) && vite.includes('src/ui/freight/DRACOLoader.js'));

type Draco = {
  Decoder: new () => { GetEncodedGeometryType(b: unknown): number; DecodeBufferToMesh(b: unknown, m: unknown): { ok(): boolean } };
  DecoderBuffer: new () => { Init(a: Int8Array, n: number): void };
  Mesh: new () => { num_points(): number; num_faces(): number };
  TRIANGULAR_MESH: number;
};
const ctx = vm.createContext({ console, WebAssembly, setTimeout, clearTimeout, URL, TextDecoder, performance });
vm.runInContext(readFileSync('src/ui/freight/decoder.txt', 'utf8'), ctx);
const make = vm.runInContext('DracoDecoderModule', ctx) as (c: object) => void;
const wasmBinary = readFileSync(new URL(wasmPath, new URL('../../src/ui/freight/', import.meta.url)));
const draco = await new Promise<Draco>((resolve) => make({ wasmBinary, onModuleLoaded: resolve }));

for (const name of ['truck', 'container', 'rack', 'crane', 'pallet']) {
  const bytes = new Int8Array(readFileSync(`src/ui/freight/${name}.drc.wasm`));
  const buffer = new draco.DecoderBuffer();
  buffer.Init(bytes, bytes.length);
  const decoder = new draco.Decoder();
  const mesh = new draco.Mesh();
  const triangles = decoder.GetEncodedGeometryType(buffer) === draco.TRIANGULAR_MESH; // read before decoding moves the buffer on
  const status = decoder.DecodeBufferToMesh(buffer, mesh);
  ok(`${name}.drc decodes to a mesh with the shipped decoder`, triangles && status.ok() && mesh.num_points() > 0 && mesh.num_faces() > 0, `${mesh.num_points()} points, ${mesh.num_faces()} faces`);
}

done();
