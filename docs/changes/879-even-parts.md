## Browser tests are divided by how long they take (#879)

CI dealt the browser tests out in turn, so one of the six parts could get several slow ones and everyone waited for it.
The 40 slowest now go to the parts first, by their measured time (`scripts/browser-slow.json`). Every test still runs once.
