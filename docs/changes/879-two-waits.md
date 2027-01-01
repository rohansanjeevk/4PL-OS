## Shorter waits and two steadier browser tests (#879)

- `replan` and `optimise` move the page's clock on where they waited 18 and 12 seconds in real time. On a Mac `replan`
  went from 34 to 8 seconds. Both were checked to fail on builds broken on purpose. `optimise` now also checks that
  events arrived while the proof stayed on screen.
- `lanemapphone` reads the map's zoom only once the map has reported it; `branches` takes its first count only once the
  workspace's own late events (radar warnings, sample rate cards, diesel prices) are saved.
