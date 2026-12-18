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
package that carries it is MIT. Shipped as vendor/tesseract/eng.traineddata.gz.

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

## DuckDB-Wasm 1.33.1-dev57.0 (`@duckdb/duckdb-wasm`)

MIT License. Copyright 2018–2025 Stichting DuckDB Foundation. https://github.com/duckdb/duckdb-wasm
Used by the workbench's DuckDB engine (src/kernel/duck.ts). Its engine file ships gzipped (scripts/prepare-duckdb.mjs).

## Draco

Google Draco (Apache License 2.0, https://github.com/google/draco). The original draco_wasm_wrapper.js from three 0.187.0 examples/jsm/libs/draco is shipped unchanged as src/ui/freight/decoder.txt for the classic worker. The matching WebAssembly decoder comes from three. See src/ui/freight/DRACO-LICENSE.txt.
