## The network panel stays off the first screen (#2123)

`sources.network` now loads `kernel/panel.ts` on demand instead of importing it statically: only the radar, Globe and Twin read the simulated wider-network panel, and the kernel asks for it on a timer after the first paint. A reset that arrives before the panel has loaded is remembered and applied when it does, so a world change still re-simulates every journey.
