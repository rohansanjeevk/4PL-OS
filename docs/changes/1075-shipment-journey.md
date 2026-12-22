## A shipment as a journey you can explore (#1075)

A shipment opens on one chart: its legs on a time axis, plan over actual, with the time each stretch lost drawn at its
true length, the present moment, and the arrival ahead as 20 equally likely dots instead of a single date. Exceptions,
documents and sensor readings sit on the same axis. Point at a mark, or walk the marks with the arrow keys, to see its
detail; click or press Enter to open it below. "Biggest loss" and "Ahead" zoom the axis, replay moves the present moment
back, and the same facts are in a table. The dots are an estimate from the OS's own past prediction errors for the mode
and distance (the errors behind the 80% range), and say how many they come from. `kernel/journey.ts`, `ui/Journey.tsx`.
