## Live site build reads the map tile address (#706, part)

The deploy workflow passes the repository variable `MAP_TILES_URL` to the build on `main`, so the live site draws the OpenStreetMap tiles from the R2 bucket `4pl-os-tiles` (all 11 markets at the default zooms, 3.6 GB). Pull request previews keep the bundled basemap. `docs/MAP-TILES.md` said to set it in Cloudflare Pages, which never reaches a build made by GitHub Actions; corrected.
