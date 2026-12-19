#!/usr/bin/env bash
# Builds the road network file (#458) on a machine that can download OpenStreetMap data (a Mac with Homebrew, say).
# Needs osmium-tool and Node: `brew install osmium-tool node`. Downloads about 1.5 GB into .roads/ (git ignores it).
# Then: git add src/assets/roads.gz.wasm && git commit -m "Road network data (#458)" && git push
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .roads
command -v osmium >/dev/null || { echo "osmium not found: brew install osmium-tool"; exit 1; }
if [ ! -f .roads/india-latest.osm.pbf ]; then
  curl -L --fail -o .roads/india-latest.osm.pbf https://download.geofabrik.de/asia/india-latest.osm.pbf
fi
DATE=$(osmium fileinfo -g header.option.osmosis_replication_timestamp .roads/india-latest.osm.pbf 2>/dev/null | cut -c1-10 || true)
osmium tags-filter --overwrite .roads/india-latest.osm.pbf \
  w/highway=motorway,motorway_link,trunk,trunk_link,primary,primary_link,secondary \
  -o .roads/india-roads.osm.pbf
osmium export --overwrite .roads/india-roads.osm.pbf -f geojsonseq --geometry-types=linestring \
  -o .roads/india-roads.geojsonseq
NODE_OPTIONS=--max-old-space-size=8192 node scripts/gen-roads.mjs .roads/india-roads.geojsonseq --source-date "${DATE:-$(date +%F)}" "$@"
