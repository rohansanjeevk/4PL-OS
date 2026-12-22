## Steadier browser tests for the live map flows (#1032)

Three tests in `mapflows.spec.ts` failed at random. The clock test allowed 0.8 s for a frame that software drawing
can take longer over; the hover test swept the map blindly for a dot, from seconds to over three minutes depending on
the practice data; the port strike test took any pulsing incident for the strike. Each now waits for, or points at,
the thing it checks. The app is unchanged.
