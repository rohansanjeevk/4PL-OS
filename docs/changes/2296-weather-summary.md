## Weather warnings: operator summary by level, timing and shipments due (#2296)

Weather warned ahead now opens with a summary of the recorded warnings still in force or to come: total, red/orange/yellow, under way vs to come, on our lanes vs touching none, and the distinct shipments due through them. The figure is `weatherSummary` in `kernel/metrics.ts` beside the other operator summaries, with its catalogue definition, and the line is labelled `(simulated)` in the sandbox. Complete counts only; the summary forecasts nothing, adds no delay, contacts nobody and changes no warning.
