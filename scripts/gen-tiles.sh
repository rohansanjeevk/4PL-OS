#!/usr/bin/env bash
# Builds street-level map tiles (#706) on a machine that can download OpenStreetMap data (a Mac, say), like
# scripts/gen-roads.sh. One PMTiles file per market (scripts/tile-markets.json), cut from a free Protomaps basemap
# build of the whole planet: `pmtiles extract` reads only the tiles inside the market's box over HTTP range
# requests, so the planet file itself is never downloaded.
#
#   bash scripts/gen-tiles.sh in              one market (ids in scripts/tile-markets.json)
#   bash scripts/gen-tiles.sh in gcc jp       several
#   bash scripts/gen-tiles.sh all             every market
#   bash scripts/gen-tiles.sh in --dry-run    report the size at each zoom, download nothing
#   bash scripts/gen-tiles.sh in --maxzoom=14 street level (much bigger: see the dry-run sizes first)
#
# Needs Node and the pmtiles command (a single binary: https://github.com/protomaps/go-pmtiles/releases, or
# `brew install pmtiles`). Without it on the path, set PMTILES to where it is. The Protomaps build is the newest
# daily one unless BUILD=YYYYMMDD names another (builds are kept about a week: https://maps.protomaps.com/builds).
#
# Files land in .tiles/ (git ignores it) with the label fonts and icons from the Protomaps basemaps assets, and a
# size report. Nothing here uploads anything or reads a credential: uploading to Cloudflare R2 is the owner's step
# (docs/MAP-TILES.md), and the end of the run prints the exact commands for it, using R2_BUCKET and R2_ACCOUNT_ID
# from the environment when they are set (names only, never keys).
set -euo pipefail
cd "$(dirname "$0")/.."
PMTILES=${PMTILES:-pmtiles}
OUT=${TILES_OUT:-.tiles}

ids=(); maxzoom=""; dry=0; assets=1
for a in "$@"; do
  case "$a" in
    --dry-run) dry=1 ;;
    --no-assets) assets=0 ;;
    --maxzoom=*) maxzoom=${a#--maxzoom=} ;;
    --*) echo "unknown option $a (options: --dry-run, --maxzoom=N, --no-assets)"; exit 1 ;;
    *) ids+=("$a") ;;
  esac
done
[ ${#ids[@]} -eq 0 ] && { echo "usage: bash $0 <market id ...|all> [--dry-run] [--maxzoom=N] [--no-assets]"; exit 1; }
if [ "${ids[0]}" = all ]; then ids=($(node -e "console.log(require('./scripts/tile-markets.json').markets.map(m=>m.id).join(' '))")); fi
case "$maxzoom" in ''|*[!0-9]*) [ -z "$maxzoom" ] || { echo "--maxzoom needs a whole number, got $maxzoom"; exit 1; } ;; esac

command -v "$PMTILES" >/dev/null 2>&1 || { echo "pmtiles not found: brew install pmtiles, or download it from https://github.com/protomaps/go-pmtiles/releases and set PMTILES to its path"; exit 1; }

# the newest daily build Protomaps still serves, unless BUILD names one
build=${BUILD:-}
if [ -z "$build" ]; then
  for back in 0 1 2 3 4 5 6; do
    day=$(node -e "const d=new Date(Date.now()-$back*864e5);console.log(d.toISOString().slice(0,10).replace(/-/g,''))")
    if curl -fsI "https://build.protomaps.com/$day.pmtiles" >/dev/null 2>&1; then build=$day; break; fi
  done
  [ -n "$build" ] || { echo "no Protomaps daily build found in the last week; set BUILD=YYYYMMDD (see https://maps.protomaps.com/builds)"; exit 1; }
fi
src="https://build.protomaps.com/$build.pmtiles"
echo "Protomaps basemap build $build (OpenStreetMap data): $src"

mkdir -p "$OUT"
report="$OUT/size-report.md"
{
  echo "# Map tile sizes (#706)"
  echo
  echo "Cut from the Protomaps basemap build of $build (OpenStreetMap data) with \`pmtiles extract --bbox --maxzoom\`."
  echo "Each extra zoom roughly triples a file. Street level is zoom 14-15."
  echo
  echo "| Market | Box (west,south,east,north) | Max zoom | Size |"
  echo "|---|---|---|---|"
} > "$report"

human() { node -e "const n=$1;console.log(n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB')"; }

failed=()
for id in "${ids[@]}"; do
  info=$(node -e "const m=require('./scripts/tile-markets.json').markets.find(x=>x.id==='$id'); if(!m){process.exit(2)} console.log([m.name,m.bbox.join(','),m.maxzoom,m.file].join('|'))") || { echo "unknown market $id (ids: $(node -e "console.log(require('./scripts/tile-markets.json').markets.map(m=>m.id).join(' '))"))"; failed+=("$id"); continue; }
  IFS='|' read -r name bbox defzoom file <<< "$info"
  zoom=${maxzoom:-$defzoom}
  if [ "$dry" = 1 ]; then
    # sizes at the default zoom and the street-level ones, so the owner can pick before anything downloads
    for z in 9 10 11 12 13 14 15; do
      [ "$z" -lt "$defzoom" ] && continue
      echo "== $id ($name) zoom $z, dry run"
      size=$("$PMTILES" extract "$src" "$OUT/$file" --bbox="$bbox" --maxzoom="$z" --dry-run 2>&1 | node -e "
        let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
          const m=s.match(/archive size of ([\d.]+) (B|KB|MB|GB|TB)/i);
          if(!m){console.log('');return}
          const mult={B:1,KB:1e3,MB:1e6,GB:1e9,TB:1e12}[m[2].toUpperCase()];
          console.log(Math.round(parseFloat(m[1])*mult));
        })") || size=""
      if [ -n "$size" ]; then
        echo "   $(human "$size")"
        echo "| $name ($id) | $bbox | $z | $(human "$size") |" >> "$report"
      else
        echo "   size not reported by pmtiles; run without --dry-run to build it and read the report"
        echo "| $name ($id) | $bbox | $z | not reported |" >> "$report"
      fi
    done
    continue
  fi
  echo "== $id ($name): box $bbox, max zoom $zoom -> $OUT/$file"
  if "$PMTILES" extract "$src" "$OUT/$file" --bbox="$bbox" --maxzoom="$zoom"; then
    bytes=$(node -e "console.log(require('node:fs').statSync('$OUT/$file').size)")
    echo "   $(human "$bytes")"
    echo "| $name ($id) | $bbox | $zoom | $(human "$bytes") |" >> "$report"
  else
    echo "   extract failed for $id"
    failed+=("$id")
  fi
done

# label fonts and icons, hosted in the same bucket so the map needs no font server (#706). Only the fonts/ and
# sprites/ folders of the Protomaps basemaps assets are kept.
if [ "$dry" = 0 ] && [ "$assets" = 1 ] && [ ${#failed[@]} -eq 0 ]; then
  if [ -d "$OUT/fonts" ] && [ -d "$OUT/sprites" ]; then
    echo "== label fonts and icons already in $OUT (delete them to fetch fresh ones)"
  else
    echo "== label fonts and icons from the Protomaps basemaps assets"
    tmp=$(mktemp -d)
    if curl -fsL "https://codeload.github.com/protomaps/basemaps-assets/tar.gz/refs/heads/main" -o "$tmp/assets.tar.gz" \
      && tar -xzf "$tmp/assets.tar.gz" -C "$tmp"; then
      root=$(find "$tmp" -maxdepth 1 -type d -name 'basemaps-assets-*' | head -1)
      cp -R "$root/fonts" "$OUT/fonts"
      cp -R "$root/sprites" "$OUT/sprites"
      echo "   fonts $(du -sh "$OUT/fonts" | cut -f1), sprites $(du -sh "$OUT/sprites" | cut -f1)"
    else
      echo "   could not download the label assets; streets will still draw, labels will not. Re-run to retry."
      failed+=("assets")
    fi
    rm -rf "$tmp"
  fi
fi

echo
cat "$report"
echo
echo "Size report: $report"
if [ "$dry" = 1 ]; then
  echo "Dry run: nothing was downloaded. Pick a zoom per market, then run again without --dry-run."
else
  bucket=${R2_BUCKET:-<your-bucket>}
  account=${R2_ACCOUNT_ID:-<your-account-id>}
  echo "Next, the owner's upload to Cloudflare R2 (docs/MAP-TILES.md has the dashboard steps). With an R2 API token"
  echo "in the AWS CLI's environment (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY, never in this repo):"
  echo "  aws s3 sync $OUT/ s3://$bucket/ --endpoint-url https://$account.r2.cloudflarestorage.com --exclude size-report.md"
  echo "Then set MAP_TILES_URL to the bucket's public address (its r2.dev address or custom domain) in the"
  echo "standalone build's environment and redeploy. Until then the maps keep the bundled basemap."
fi
[ ${#failed[@]} -eq 0 ] || { echo "Failed: ${failed[*]}"; exit 1; }
