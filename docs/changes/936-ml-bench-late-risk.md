## ML bench: predict which shipments will be late (#936, part of #935)

Analytics → ML bench is a guided bench for people who are not data scientists: pick the question, look at the data,
train, read the result in plain words with what drives it, and check it against the past. The first question is late
shipment risk, up to 1, 3 or 7 days before delivery is due, for all shipments or one client or mode. It trains a random
forest (`ml-random-forest`, MIT) in the background on this computer and tests it on the newest 30% of shipments, beside
ranking them by the delay already showing; when the model is not clearly better the screen says so.
On six practice books, up to a week ahead, it was level: 123 of the 141 ranked riskiest were late, against 122 by the simple rule. Practice data is
labelled as simulated, with a button to add six months of it. Separate from Evolution: it changes no other figure.
Tests: `mlrisktest`, `mlbench.spec.ts`.
