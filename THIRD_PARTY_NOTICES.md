# Third-party notices

4PL OS bundles the following open-source software. Each keeps its own licence.

## PDF.js (pdfjs-dist 6.5.438)

Apache License 2.0. https://github.com/mozilla/pdf.js
Reads the text of PDFs in the browser (src/kernel/docscan.ts). Shipped as files in the artifact folder under vendor/pdfjs/, with its licence.

## Tesseract.js 7.0.0 and tesseract.js-core 7.0.0

Apache License 2.0. https://github.com/naptha/tesseract.js, https://github.com/naptha/tesseract.js-core (a WebAssembly build of
Tesseract OCR, Apache License 2.0, https://github.com/tesseract-ocr/tesseract). Reads scans and photos of documents in the browser
(src/kernel/docscan.ts). Shipped under vendor/tesseract/, with its licence.

## Tesseract English language data (@tesseract.js-data/eng 1.0.0, 4.0.0_best_int)

The trained data is from tesseract-ocr/tessdata_best, Apache License 2.0 (https://github.com/tesseract-ocr/tessdata_best); the npm
package that carries it is MIT. Shipped as vendor/tesseract/eng.traineddata.gz.wasm (the same bytes; the artifact service refuses `.gz` names, #326).

## ONNX Runtime Web (onnxruntime-web 1.31.1)

MIT License, Copyright (c) Microsoft Corporation. https://github.com/microsoft/onnxruntime
Runs the sentence model for search by meaning in the browser (src/kernel/meaningload.ts), WebAssembly build only. Shipped under
vendor/onnx/ with its licence (the npm package carries no licence file, so the text is kept in scripts/licences/onnxruntime-web.txt).

## all-MiniLM-L6-v2, int8 (via @clay-design-system/embeddings 0.24.1)

Apache License 2.0. https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2 (the sentence-transformers authors, Nils Reimers
and Iryna Gurevych, after Microsoft's MiniLM). The int8 ONNX export and vocabulary, byte for byte the files published at
https://huggingface.co/Xenova/all-MiniLM-L6-v2 (`onnx/model_int8.onnx`, SHA-256 afdb6f1a…c848bdb1; `vocab.txt`), redistributed
unmodified. Used for search by meaning (src/kernel/meaning.ts). Shipped under vendor/minilm/ with the package's NOTICE.

## openflow3d 1.0.0-rc.8

Apache License 2.0. https://github.com/davidscotttufts/openflow3d
Used for the automated warehouse under Network → Warehouse twin → Automated (3D) (src/kernel/flowsim.ts, src/ui/Automated.tsx).
Its NOTICE file follows.

```
openflow3d
Copyright 2026 David Tufts and openflow3d contributors

This product is licensed under the Apache License, Version 2.0 (see LICENSE).

Third-party content
-------------------
Files in examples/assets (copied to site/assets for the demos). Each GLB also carries its credit in
asset.extras.credit. All were rotated, scaled and recompressed (meshopt geometry, WebP textures).

semi-truck.glb
  Tractor: "Semi Truck Baked" by 3DE_Study,
  https://sketchfab.com/3d-models/semi-truck-baked-3e8c5275aeab487fa37d227ce0bd1a9a
  Trailer: "Truck Trailer" by cmitche1,
  https://sketchfab.com/3d-models/truck-trailer-cd9a5677626f4b648a4a3b1e0d9ca5b9
  Both CC BY 4.0. Changes: combined; tractor rescaled; trailer lengthened to 13.6 m; the
  tractor's fifth wheel and fender tops lowered to 1.17 m, under a 1.2 m trailer floor.

forklift.glb
  "Forklift" by Ethian74, https://sketchfab.com/3d-models/forklift-d40cae50e04145dd997cdca415cd72ad
  CC BY 4.0. Changes: rig baked at its rest pose, scaled, forks turned to +x, simplified.

eurobox.glb
  "Euro stacking container 600 x 400 x 230 mm" by Daniel Rosehill,
  https://sketchfab.com/3d-models/55b7019a626041e58a7c4128b589004e
  CC BY 4.0. Changes: recoloured light grey, simplified.

pallet-rack.glb, pallet-jack.glb, packing-station.glb, and the pallet in pallet-load.glb
  "Pallet_Rack", "Pallet_Jack", "Packing_Station" and "Pallet_Standard" by Open Robotics
  (Cole Biesemeyer), Gazebo Fuel, https://fuel.gazebosim.org/1.0/OpenRobotics/models/<name>
  CC BY 4.0. Changes: rotated to Y-up; the pallet resized to 1.2 x 0.8 m.

human-male.glb, human-female.glb, skin-*.webp
  Made with MakeHuman / MPFB 2 (makehumancommunity.org): base mesh, body proxies, clothes,
  hair, eyes, eyebrows and skins from the MakeHuman system assets, CC0 1.0; rig: MakeHuman
  "game_engine". Idle, Walk and Work motions made for openflow3d (CC0). Changes: simplified,
  textures resized; the medium skin is the European skin darkened.

robot.glb
  Humanoid robot made for openflow3d (CC0 1.0) on the MakeHuman "game_engine" rig (CC0), with
  the same Idle, Walk and Work motions as the people.

demo-logo.svg
  A stand-in logo made for openflow3d's demo film (CC0 1.0).

case.glb, pallet-load.glb (cartons and stretch wrap)
  Made for openflow3d; cardboard texture "Cardboard004" from ambientCG.com, CC0 1.0.

concrete-color.webp, concrete-normal.webp, concrete-rough.webp
  "Concrete048" from ambientCG.com, CC0 1.0 (colour desaturated and brightened).

cladding-normal.webp
  "CorrugatedSteel003" from ambientCG.com, CC0 1.0 (normal map only).

CC BY 4.0: http://creativecommons.org/licenses/by/4.0/
CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/
```

## HiGHS 1.16.0 (`highs`, the JavaScript build)

MIT License. Copyright the HiGHS authors. https://highs.dev, https://github.com/lovasoa/highs-js
Used by network design's exact optimum (src/kernel/optimise.ts), in a background worker.
## DuckDB-Wasm 1.33.1-dev57.0 (`@duckdb/duckdb-wasm`)

MIT License. Copyright 2018–2025 Stichting DuckDB Foundation. https://github.com/duckdb/duckdb-wasm
Used by the workbench's DuckDB engine (src/kernel/duck.ts). Its engine file ships gzipped (scripts/prepare-duckdb.mjs).

## Draco

Google Draco (Apache License 2.0, https://github.com/google/draco). The original draco_wasm_wrapper.js from three 0.187.0 examples/jsm/libs/draco is shipped unchanged as src/ui/freight/decoder.txt for the classic worker. The matching WebAssembly decoder comes from three. See src/ui/freight/DRACO-LICENSE.txt.

## three.js DRACOLoader, trimmed (three 0.187.0)

MIT License, Copyright © 2010-2026 three.js authors. https://github.com/mrdoob/three.js
src/ui/freight/DRACOLoader.js is a trimmed copy of examples/jsm/loaders/DRACOLoader.js. It names only the WebAssembly decoder and
its wrapper, so the artifact folder no longer carries the decoder for browsers without WebAssembly or the glTF variant (#339).
package.json ("alias") and vite.config.ts send every import of three's DRACOLoader to it. Its worker code is unchanged.

## pmtiles 4.5.0 and @protomaps/basemaps 5.7.2

BSD 3-Clause License. https://github.com/protomaps/PMTiles, https://github.com/protomaps/basemaps
Read street-level OpenStreetMap vector tiles (PMTiles files the owner hosts on Cloudflare R2) and style them on
the flat maps (src/ui/mapkit.ts, #706). Both load only when a tile address is configured in the standalone build;
the artifact carries their code in a file it never fetches. Tile data itself is © OpenStreetMap contributors
(ODbL), credited on the map; label fonts and icons are the Protomaps basemaps assets, hosted in the same bucket.

## MapLibre GL JS 6.22.0

BSD 3-Clause License. https://github.com/maplibre/maplibre-gl-js
Used for the lanes map under Network → Lanes map (src/ui/LaneMap.tsx). Its licence file follows.

```
Copyright (c) 2023, MapLibre contributors

All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright notice,
      this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above copyright notice,
      this list of conditions and the following disclaimer in the documentation
      and/or other materials provided with the distribution.
    * Neither the name of MapLibre GL JS nor the names of its contributors
      may be used to endorse or promote products derived from this software
      without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


-------------------------------------------------------------------------------

Contains code from mapbox-gl-js v1.13 and earlier

Version v1.13 of mapbox-gl-js and earlier are licensed under a BSD-3-Clause license

Copyright (c) 2020, Mapbox
Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice,
  this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.
* Neither the name of Mapbox GL JS nor the names of its contributors
  may be used to endorse or promote products derived from this software
  without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR
CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO,
PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE,
EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.


-------------------------------------------------------------------------------

Contains code from glfx.js

Copyright (C) 2011 by Evan Wallace

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

--------------------------------------------------------------------------------

Contains a portion of d3-color https://github.com/d3/d3-color

Copyright 2010-2016 Mike Bostock
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

* Neither the name of the author nor the names of contributors may be used to
  endorse or promote products derived from this software without specific prior
  written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Sea route table (`src/assets/seakm.ts`, `src/assets/seapaths.ts`, made by `scripts/gen-searoutes.mjs`, #446)

Sailing distances and simplified paths between 52 ports, computed offline on the maritime network of Eurostat SeaRoute
(https://github.com/eurostat/searoute, European Union Public Licence 1.2), which is based on Oak Ridge National
Laboratory's CTA Transportation Network Group Global Shipping Lane Network. The network was read from the densified
copy in the searoute-js package 0.1.0 (MIT, https://github.com/johnx25bd/searoute). The network itself is not in this
repository or the app: only the distances and paths computed from it, straightened against Natural Earth 1:110m land
(public domain). The README of searoute-js says its routes are for realistic-looking maps, "not for routing purposes";
here they give planning distances for emissions and the globe, never navigation.

## Natural Earth (via world-atlas 2.0.2 and natural-earth-vector 5.2.0)

The maps' basemaps (src/assets/basemap.ts, basemap-50m.gz.wasm and basemap-10m.gz.wasm, made by
scripts/gen-basemap.mjs, #316 and #705) are Natural Earth 1:110m, 1:50m and 1:10m land and country borders, simplified,
and the 1:10m state and province lines of India and the United States. The map labels (src/assets/ne-places.gz.wasm)
are Natural Earth 1:10m populated places. Natural Earth is in the public domain (https://www.naturalearthdata.com).
The land and border TopoJSON comes from the world-atlas package, ISC License, Copyright 2013-2019 Michael Bostock;
the populated places and state lines from the natural-earth-vector repository's GeoJSON
(https://github.com/nvkelso/natural-earth-vector, version 5.2.0-pre, public domain).

## Place list (`src/assets/places.gz.wasm`, made by `scripts/gen-places.mjs`, #375)

The place finder in Network → Master data → Places searches a list derived from these sources. The list is a
produced work; the sources are credited on the screen beside it.

- Towns of 5,000 people and more: GeoNames (https://www.geonames.org), licensed CC BY 4.0, read through the
  `all-the-cities` package 3.1.0 (MIT).
- Airports with an IATA code: OpenFlights airport data (https://openflights.org/data), Open Database License
  (ODbL 1.0), read through the `airport-codes` package 1.0.2 (ISC).
- Seaports and their UN/LOCODE: NGA World Port Index (Pub. 150), a US Government work in the public domain, read
  through the `seaport-data-js` package 2.0.0 (CC BY 4.0).
- Time zones from each place's coordinates: timezone-boundary-builder (ODbL 1.0), through the `geo-tz` package
  8.1.11 (MIT).

## qrcode-generator 1.4.4

QR codes on carton and pallet labels (#390). Copyright (c) 2009 Kazuhiko Arase. MIT licence:
https://github.com/kazuhikoarase/qrcode-generator/blob/master/LICENSE. "QR Code" is a registered trademark of
DENSO WAVE INCORPORATED.

## jsQR 1.4.0

Reads QR codes from the camera or a photo where the browser has no BarcodeDetector (#390). Copyright 2017 Cosmo Wolfe.
Apache License 2.0: https://github.com/cozmo/jsQR/blob/master/LICENSE. Loaded only when a label is read.

## H3 4.5.0 (`h3-js`)

Apache License 2.0. Copyright Uber Technologies, Inc. https://github.com/uber/h3-js (the JavaScript build of
https://github.com/uber/h3, Apache License 2.0). Hexagon cells for lanes, areas and the Lanes map's hexagon layer
(src/kernel/spatial.ts). Loaded only when that file is.

## Turf.js 7.5.1 (`@turf/helpers`, `@turf/point-to-line-distance`, `@turf/boolean-point-in-polygon`, `@turf/buffer`, `@turf/circle`, `@turf/line-chunk`, `@turf/length` and the modules they use)

MIT License. Copyright (c) 2019 Morgan Herlocker. https://github.com/Turfjs/turf. Distance from a point to a lane,
lane corridors and areas (src/kernel/spatial.ts). `@turf/buffer` brings JSTS 2.7.2 through `@turf/jsts`
(https://github.com/DenisCarriere/turf-jsts, dual-licensed EDL-1.0 or EPL-1.0; used here under the Eclipse
Distribution License 1.0, a BSD-style licence) and d3-geo 2.0.2 (BSD 3-Clause, Copyright Mike Bostock). Loaded only
with src/kernel/spatial.ts.

## Road network (src/assets/roads.gz.wasm, #458)

India's motorways, trunk, primary and secondary roads, © OpenStreetMap contributors, available under the Open Database
Licence 1.0 (https://opendatacommons.org/licenses/odbl/1-0/), from the Geofabrik extract of 18 December 2026. The file
is a derived database (junctions and road lengths) made by `scripts/gen-roads.mjs`; the same licence applies to it.

## ml-random-forest 2.1.0 (with ml-cart, ml-matrix, ml-array-mean, ml-array-median, ml-array-mode and random-js)

MIT License. Copyright (c) the mljs authors. https://github.com/mljs/random-forest. The ML bench's late-risk model
(src/kernel/work/mlforest.ts, #936). Loaded only when a person trains one.

## @bsull/augurs 0.11.1

MIT OR Apache-2.0. Copyright (c) Grafana Labs and the augurs authors. https://github.com/grafana/augurs. The ML bench's
volume forecast (AutoETS, src/kernel/work/mlets.ts, #938). Loaded only when a person makes one.

## ml-isolation-forest 0.1.0 (with ml-array-max and ml-array-min)

MIT License. Copyright (c) the mljs authors. https://github.com/mljs/isolation-forest. The ML bench's unusual invoices
(src/kernel/work/mliforest.ts, #939). Loaded only when a person asks for them.
