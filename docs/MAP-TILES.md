# Street-level map tiles (#706)

The flat maps (Network → Lanes map, the place finder's map, the trip map) draw the bundled Natural Earth basemap
with no outside request. In the standalone build they can also draw street-level OpenStreetMap detail from
PMTiles files the owner hosts on Cloudflare R2. Nothing is on until the owner does the steps below: with no
`MAP_TILES_URL` in the build, every map behaves exactly as before, and the Claude artifact never carries the
setting, so it never contacts a tile host.

How it fits together:

- `scripts/gen-tiles.sh` cuts one PMTiles file per market (`scripts/tile-markets.json`: India, the Gulf states,
  Japan, Southeast Asia, China, western and central Europe, Mexico, the United States, Canada, Brazil, Australia)
  from a free Protomaps basemap build of OpenStreetMap data, with `pmtiles extract --bbox --maxzoom`. It also
  copies the label fonts and icons from the Protomaps basemaps assets, so labels need no font server, and writes a
  size report. It uploads nothing and reads no credential.
- The files go in an R2 bucket. The browser reads them with HTTP range requests (the `pmtiles` protocol in
  MapLibre), so a multi-gigabyte file still only sends the tiles on screen. R2 serves range requests; Cloudflare
  Pages does not, which is why the files live in R2 and not beside the app.
- The app opens the file for the market in view once the map is zoomed past country level, draws it under the
  lanes, sites and bundled main roads, and shows "© OpenStreetMap contributors" on the map. If the bucket is
  unreachable, the bundled basemap underneath still draws.

## Sizes, and picking a zoom

Each extra zoom roughly triples a file, and street level is zoom 14–15, so a whole country at street level is
gigabytes. The defaults in `scripts/tile-markets.json` are modest (zoom 9–12 by market, each file roughly 100–650 MB on
the 2026-12-21 build): town and main-road detail, well past the bundled basemap, at a size that uploads quickly. Before building, get
the real numbers for every market and zoom without downloading anything:

```sh
bash scripts/gen-tiles.sh all --dry-run
```

That writes `.tiles/size-report.md` with a size per market at its default zoom and at 12, 13, 14 and 15. Pick
per market from that table (India at 14 is the street-level choice; the file is large in the bucket but the
browser still reads only the tiles it shows), then build:

```sh
bash scripts/gen-tiles.sh in --maxzoom=14
bash scripts/gen-tiles.sh gcc jp sea
```

## The owner's Cloudflare steps

1. **Create the bucket.** Cloudflare dashboard → R2 Object Storage → Create bucket. Any name, for example
   `4pl-os-tiles`. No other setting is needed at creation.
2. **Upload the files.** Either drag the contents of `.tiles/` (the `.pmtiles` files plus the `fonts/` and
   `sprites/` folders, keeping those folder names) into the bucket in the dashboard, or use an API token: R2 →
   Manage R2 API Tokens → Create API token, with **Object Read & Write** permission scoped to this bucket only.
   The token gives an access key ID and a secret access key; keep them out of this repo and out of chat. With
   them in the AWS CLI's environment on the machine that built the tiles:

   ```sh
   export AWS_ACCESS_KEY_ID=<the token's access key id>
   export AWS_SECRET_ACCESS_KEY=<the token's secret access key>
   aws s3 sync .tiles/ s3://4pl-os-tiles/ \
     --endpoint-url https://<your-account-id>.r2.cloudflarestorage.com \
     --exclude size-report.md
   ```

   The account ID is on the R2 overview page. The script prints this command with `R2_BUCKET` and
   `R2_ACCOUNT_ID` filled in when they are set. A read-only token is enough for later re-uploads from a machine
   that only checks; the sync itself needs write.
3. **Make the bucket public.** Bucket → Settings → Public access. Either enable the `r2.dev` subdomain (quick;
   Cloudflare rate-limits it and does not recommend it for production) or, better, connect a custom domain you
   control, for example `tiles.<your-domain>`, in the same Settings page. Note the public address, for example
   `https://tiles.example.com` or `https://pub-<hash>.r2.dev`. Everything in the bucket becomes readable by
   anyone with the address: it holds only public OpenStreetMap tiles, fonts and icons, so keep nothing else in it.
4. **Set CORS** so the app's origin may read the files with range requests. Bucket → Settings → CORS policy:

   ```json
   [
     {
       "AllowedOrigins": ["https://4pl-os.pages.dev"],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["range", "if-match"],
       "ExposeHeaders": ["etag", "content-range", "accept-ranges"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```

   Add any other origin the standalone app is served from (a preview domain, `http://localhost:5173` for local
   development) to `AllowedOrigins`.
5. **Point the build at it.** Set `MAP_TILES_URL` to the bucket's public address (no trailing path to a file: the
   address itself, for example `https://tiles.example.com`) as a **GitHub repository variable** (repository →
   Settings → Secrets and variables → Actions → Variables), then push to `main` or re-run the last Preview run on
   `main`. GitHub Actions builds the site and only uploads the result (`.github/workflows/preview.yml`), so a
   variable set in Cloudflare Pages never reaches the build. Only `main` gets it: pull request previews keep the
   bundled basemap, because the CORS policy above names the live site alone. The build writes the address into
   `/backend-config.js` and names its origin in the Content-Security-Policy, so no other setting changes. The
   address is public by design; never put a token or a signed address in it (the app refuses an address with
   credentials, a query or a fragment).
6. **Check it.** Open Network → Lanes map, zoom into India (or another uploaded market) past country level: streets
   and place labels draw, and the map's credit reads "© OpenStreetMap contributors". Zooming to street level works
   up to zoom 15, with detail capped at the zoom the file was cut to. Removing `MAP_TILES_URL` and redeploying
   turns it all off again.

Rebuilding fresher tiles later is the same loop: run the script, sync `.tiles/` again. The file names stay the
same, so no build change is needed; browsers may cache range responses, so a hard refresh shows the new data.

## What is not built

- The Claude artifact keeps the bundled basemap only. Whether its file server supports range requests was not
  tested, and a country file does not fit the artifact's folder budget at street level; the size report is the
  input if that is revisited.
- One market file is open at a time (the one holding the centre of the view). A view straddling two markets draws
  street detail on the centre's side and the bundled basemap on the other.
- No terrain, no routing from these tiles: road legs still come from the bundled road networks.
