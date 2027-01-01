## Fix for red main: browser tests wait for the font request (#2123)

Since #2165 the font stylesheet is asked for once the browser is idle, so it could land inside
the window a test counts outside requests over (`outsideBefore` in placefind, lanemap, livemap,
maps, setupcrew and mapflows), failing Browser shard 3 on main. The shared fixture's `open()`
now waits until the app has asked for the fonts, so every test starts counting after that
request, as it did before #2165. No outside-request assertion changes.
