#!/usr/bin/env bash
# Builds road network files (#458, #548) on a machine that can download OpenStreetMap data (a Mac, say).
#   ./scripts/gen-roads.sh in            one region (ids in scripts/road-regions.json)
#   ./scripts/gen-roads.sh us eu cn      several
#   ./scripts/gen-roads.sh all           every region
# Needs Node and osmium. Without osmium installed, set OSMIUM to run it another way, for example through Docker:
#   OSMIUM="docker run --rm -v $PWD:$PWD -w $PWD debian-osmium osmium" ./scripts/gen-roads.sh us
# Each extract is downloaded into .roads/ (git ignores it), cut down to main roads and the download deleted, unless
# KEEP=1, so disk use stays near the largest single extract (the US is about 11 GB). Extra options after the region
# ids go to scripts/gen-roads.mjs (for example --classes motorway,trunk to make a file smaller).
# Then: git add src/assets/roads*.gz.wasm && git commit -m "Road network data" && git push
set -euo pipefail
cd "$(dirname "$0")/.."
OSMIUM=${OSMIUM:-osmium}
$OSMIUM --version >/dev/null 2>&1 || { echo "osmium not found: brew install osmium-tool, or set OSMIUM (see the top of this script)"; exit 1; }
mkdir -p .roads
ids=(); extra=()
for a in "$@"; do if [[ $a == --* || ${#extra[@]} -gt 0 ]]; then extra+=("$a"); else ids+=("$a"); fi; done  # bash 3.2 (macOS) safe
[ ${#ids[@]} -eq 0 ] && { echo "usage: $0 <region id ...|all> [options for gen-roads.mjs]"; exit 1; }
if [ "${ids[0]}" = all ]; then ids=($(node -e "console.log(require('./scripts/road-regions.json').regions.map(r=>r.id).join(' '))")); fi
failed=()
for id in "${ids[@]}"; do
  info=$(node -e "const r=require('./scripts/road-regions.json').regions.find(x=>x.id==='$id'); if(!r){process.exit(2)} console.log([r.file,r.classes,r.extracts.join(' ')].join('|'))") || { echo "unknown region $id"; failed+=("$id"); continue; }
  IFS='|' read -r file classes extracts <<< "$info"
  echo "== $id: $extracts"
  filter="w/highway=$(echo "$classes" | sed 's/\([a-z]*\)/\1,\1_link/g;s/secondary_link/secondary/')"
  parts=(); date=""; ok=1
  for ex in $extracts; do
    name=$(basename "$ex")
    pbf=".roads/$name-latest.osm.pbf"; cut=".roads/$name-roads.osm.pbf"
    if [ ! -f "$cut" ]; then
      [ -f "$pbf" ] || curl -L --fail -o "$pbf" "https://download.geofabrik.de/$ex-latest.osm.pbf" || { echo "download failed: $ex"; ok=0; break; }
      [ -z "$date" ] && date=$($OSMIUM fileinfo -g header.option.osmosis_replication_timestamp "$pbf" 2>/dev/null | cut -c1-10 || true)
      $OSMIUM tags-filter --overwrite "$pbf" "$filter" -o "$cut"
      [ "${KEEP:-0}" = 1 ] || rm -f "$pbf"
    fi
    parts+=("$cut")
  done
  [ $ok = 1 ] || { failed+=("$id"); continue; }
  merged=".roads/$id-merged.osm.pbf"
  if [ ${#parts[@]} -gt 1 ]; then $OSMIUM merge --overwrite "${parts[@]}" -o "$merged"; else cp "${parts[0]}" "$merged"; fi
  $OSMIUM export --overwrite "$merged" -f geojsonseq --geometry-types=linestring -o ".roads/$id.geojsonseq"
  NODE_OPTIONS=--max-old-space-size=12288 node scripts/gen-roads.mjs ".roads/$id.geojsonseq" --out "src/assets/$file" \
    --classes "$classes" --region "$id" --source "Geofabrik $extracts" --source-date "${date:-$(date +%F)}" ${extra[@]+"${extra[@]}"}
  rm -f ".roads/$id.geojsonseq"
done
echo "Now: npx tsx scripts/gen-roadkm.ts (refreshes the places-on-record table), then commit src/assets/roads*.gz.wasm and src/kernel/roadkm.gen.ts"
[ ${#failed[@]} -eq 0 ] || { echo "Failed: ${failed[*]}"; exit 1; }
