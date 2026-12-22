## Street-level map tiles from OpenStreetMap, hosted on R2 (#706, part)

The flat maps can now draw street-level OpenStreetMap detail in the standalone build, once the owner hosts the
tile files: `scripts/gen-tiles.sh` cuts one PMTiles file per market (India, the Gulf states, Japan, Southeast
Asia, China, western and central Europe, Mexico, the United States, Canada, Brazil, Australia) from a free
Protomaps basemap build with `pmtiles extract --bbox --maxzoom`, copies the label fonts and icons beside them,
and reports sizes per market and zoom (`--dry-run` reports without downloading) so the owner picks what ships.
Uploaded to a public Cloudflare R2 bucket and named by `MAP_TILES_URL` in the standalone build's environment
(`docs/MAP-TILES.md` has the exact dashboard steps: bucket, public access or custom domain, CORS, an
object-read/write token for the upload), the lanes, place and trip maps open the market in view past country
level, zoom to street level (15), and credit © OpenStreetMap contributors. With no `MAP_TILES_URL` — always the
case in the Claude artifact — nothing changes: the bundled Natural Earth basemap draws and no map service is
contacted, and if the bucket cannot be read the bundled basemap still draws underneath. New pure
`kernel/maptiles.ts`; `pmtiles` 4.5.0 and `@protomaps/basemaps` 5.7.2 (BSD-3-Clause) load only when tiles are
configured. Tests `tests/logic/maptilestest.ts`. No migration, no event, no secret: the bucket, its public
access, CORS and the upload are the owner's steps, the owner picked the default zooms (roughly 100–650 MB per market; fuller street detail stays an opt-in `--maxzoom` flag) and set up the R2 bucket, so #706 stays open until the upload and seeing street detail in the standalone build.
